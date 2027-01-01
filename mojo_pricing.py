#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Read MOJO's live price expressions for chat / image cost tracking.

MOJO's /api/pricing returns a ``billing_expr`` per model (tiered formulas with
``param()`` / ``tier()`` / ``fixed()``).  Chat costs are the largest p/c
coefficients (so context-length tiers use the expensive tier); image variants
are evaluated with their actual resolution / mode parameters.
"""

from __future__ import annotations

import ast
import re
from typing import Any, Dict, Mapping, Optional, Tuple


_NUM_RE = re.compile(r"(?<![A-Za-z0-9_])p\s*\*\s*([0-9]+(?:\.[0-9]+)?)")
_NUMC_RE = re.compile(r"(?<![A-Za-z0-9_])c\s*\*\s*([0-9]+(?:\.[0-9]+)?)")
_TOKEN_RE = re.compile(
    r"\s*(?:(?P<num>[0-9]+(?:\.[0-9]+)?)|"
    r"(?P<str>\"(?:[^\"\\]|\\.)*\"|'(?:[^'\\]|\\.)*')|"
    r"(?P<op>\|\||&&|==|!=|<=|>=|[?:+\-*/<>(),\[\]])|"
    r"(?P<id>[A-Za-z_][A-Za-z0-9_]*))"
)


class ExprError(ValueError):
    pass


def model_rows(pricing: Mapping[str, Any]) -> Dict[str, Dict[str, Any]]:
    out: Dict[str, Dict[str, Any]] = {}
    for row in pricing.get("data") or []:
        if isinstance(row, dict) and row.get("model_name"):
            out[str(row["model_name"])] = row
    return out


def token_cost_from_expr(expr: str) -> Optional[Dict[str, float]]:
    ps = [float(x) for x in _NUM_RE.findall(str(expr or ""))]
    cs = [float(x) for x in _NUMC_RE.findall(str(expr or ""))]
    if not ps or not cs:
        return None
    return {"in": max(ps), "out": max(cs)}


def per_call_cost_from_expr(expr: str) -> Optional[Dict[str, float]]:
    m = re.search(r"fixed\(\s*([0-9]+(?:\.[0-9]+)?)\s*\)", str(expr or ""))
    if not m:
        return None
    value = float(m.group(1))
    return {"standard": value, "long": value}


def chat_cost(row: Mapping[str, Any], kind: str) -> Optional[Dict[str, float]]:
    expr = str(row.get("billing_expr") or "")
    if kind == "per_call":
        return per_call_cost_from_expr(expr)
    return token_cost_from_expr(expr)


def _as_number(v: Any) -> float:
    if isinstance(v, bool):
        return 1.0 if v else 0.0
    if isinstance(v, (int, float)):
        return float(v)
    try:
        return float(v)
    except (TypeError, ValueError):
        raise ExprError("not a number: %r" % (v,))


class _Evaluator:
    def __init__(self, expr: str, params: Mapping[str, Any]):
        self.expr = expr
        self.params = params
        self.tokens = []
        self.i = 0

    def tokenize(self) -> None:
        pos = 0
        while pos < len(self.expr):
            m = _TOKEN_RE.match(self.expr, pos)
            if not m:
                if self.expr[pos:].strip():
                    raise ExprError("bad token at %r" % self.expr[pos:pos + 30])
                break
            pos = m.end()
            kind = m.lastgroup
            val = m.group(kind)
            self.tokens.append((kind, val))
        self.tokens.append(("eof", ""))

    def peek(self, value: Optional[str] = None) -> bool:
        tok = self.tokens[self.i]
        return tok[1] == value if value is not None else tok[0] != "eof"

    def take(self, value: Optional[str] = None) -> Tuple[str, str]:
        tok = self.tokens[self.i]
        if value is not None and tok[1] != value:
            raise ExprError("expected %r, got %r" % (value, tok[1]))
        self.i += 1
        return tok

    def atom(self) -> Any:
        kind, val = self.take()
        if kind == "num":
            return float(val)
        if kind == "str":
            try:
                return ast.literal_eval(val)
            except Exception:
                raise ExprError("bad string")
        if kind == "id":
            if val == "true":
                return True
            if val == "false":
                return False
            if val == "null":
                return None
            if self.peek("("):
                self.take("(")
                args = []
                if not self.peek(")"):
                    while True:
                        args.append(self.ternary())
                        if self.peek(","):
                            self.take(",")
                            continue
                        break
                self.take(")")
                if val == "param":
                    return self.params.get(args[0], "") if args else ""
                if val == "tier":
                    return args[1] if len(args) > 1 else None
                if val == "fixed":
                    return args[0] if args else 0
                if val == "has":
                    return len(args) > 1 and str(args[1]) in str(args[0])
                if val == "int":
                    return int(_as_number(args[0])) if args else 0
                if val == "split":
                    return str(args[0]).split(str(args[1])) if len(args) > 1 else [str(args[0])]
                if val == "len":
                    return len(args[0]) if args else 0
                if val == "abs":
                    return abs(_as_number(args[0]))
                raise ExprError("unknown function %s" % val)
            if val in self.params:
                return self.params[val]
            return None
        if val == "(":
            v = self.ternary()
            self.take(")")
            return v
        raise ExprError("unexpected token %r" % val)

    def primary(self) -> Any:
        v = self.atom()
        while self.peek("["):
            self.take("[")
            idx = self.ternary()
            self.take("]")
            try:
                v = v[int(_as_number(idx))]
            except (TypeError, IndexError, KeyError):
                raise ExprError("bad index")
        return v

    def unary(self) -> Any:
        if self.peek("!"):
            self.take("!")
            return not bool(self.unary())
        if self.peek("-"):
            self.take("-")
            return -_as_number(self.unary())
        if self.peek("+"):
            self.take("+")
            return _as_number(self.unary())
        return self.primary()

    def mul(self) -> Any:
        v = self.unary()
        while self.peek("*") or self.peek("/"):
            op = self.take()[1]
            r = self.unary()
            v = _as_number(v) * _as_number(r) if op == "*" else _as_number(v) / _as_number(r)
        return v

    def add(self) -> Any:
        v = self.mul()
        while self.peek("+") or self.peek("-"):
            op = self.take()[1]
            r = self.mul()
            v = _as_number(v) + _as_number(r) if op == "+" else _as_number(v) - _as_number(r)
        return v

    def cmp(self) -> Any:
        v = self.add()
        while self.peek("==") or self.peek("!=") or self.peek("<") or self.peek(">") or self.peek("<=") or self.peek(">="):
            op = self.take()[1]
            r = self.add()
            if op == "==":
                v = v == r
            elif op == "!=":
                v = v != r
            elif op == "<":
                v = _as_number(v) < _as_number(r)
            elif op == ">":
                v = _as_number(v) > _as_number(r)
            elif op == "<=":
                v = _as_number(v) <= _as_number(r)
            else:
                v = _as_number(v) >= _as_number(r)
        return v

    def and_(self) -> Any:
        v = self.cmp()
        while self.peek("&&"):
            self.take()
            r = self.cmp()
            v = bool(v) and bool(r)
        return v

    def or_(self) -> Any:
        v = self.and_()
        while self.peek("||"):
            self.take()
            r = self.and_()
            v = bool(v) or bool(r)
        return v

    def ternary(self) -> Any:
        v = self.or_()
        if self.peek("?"):
            self.take("?")
            a = self.ternary()
            self.take(":")
            b = self.ternary()
            return a if v else b
        return v

    def eval(self) -> Any:
        self.tokenize()
        v = self.ternary()
        if self.tokens[self.i][0] != "eof":
            raise ExprError("trailing tokens near %r" % self.tokens[self.i][1])
        return v


def eval_billing_expr(expr: str, params: Mapping[str, Any]) -> float:
    value = _Evaluator(str(expr or ""), params).eval()
    n = _as_number(value)
    if n <= 0:
        raise ExprError("non-positive price")
    return n


def image_variant_cost(
    row: Mapping[str, Any], variant: Mapping[str, Any]
) -> Optional[float]:
    expr = str(row.get("billing_expr") or "")
    if expr.strip():
        params: Dict[str, Any] = {}
        if variant.get("resolution"):
            params["resolution"] = variant["resolution"]
            params.setdefault("size", {
                "1k": "1024x1024", "2k": "2048x2048", "4k": "4096x4096",
            }.get(str(variant["resolution"]).lower(), ""))
        if variant.get("mode"):
            params["mode"] = variant["mode"]
        if variant.get("size"):
            params["size"] = variant["size"]
        try:
            return eval_billing_expr(expr, params)
        except ExprError:
            return None
    try:
        price = float(row.get("model_price") or 0)
    except (TypeError, ValueError):
        return None
    return price if price > 0 else None


def image_cost_map(
    catalog: Mapping[str, Any], pricing: Mapping[str, Any]
) -> Tuple[Dict[str, Dict[str, float]], list[str]]:
    rows = model_rows(pricing)
    out: Dict[str, Dict[str, float]] = {}
    bad: list[str] = []
    for model in catalog.get("models") or []:
        if not isinstance(model, dict):
            continue
        mid = str(model.get("id") or "")
        row = rows.get(mid)
        if row is None:
            continue
        found: Dict[str, float] = {}
        for variant in model.get("variants") or []:
            if not isinstance(variant, dict):
                continue
            key = str(variant.get("key") or "")
            cost = image_variant_cost(row, variant)
            if cost is None:
                bad.append("%s/%s" % (mid, key))
            else:
                found[key] = cost
        out[mid] = found
    return out, bad
