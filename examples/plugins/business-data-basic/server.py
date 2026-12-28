"""A line-delimited MCP stdio server using only the Python standard library."""
import json
import sys

DATA = {
    "sales": [{"product": "A", "amount": 1200}, {"product": "B", "amount": 800}],
    "inventory": [{"product": "A", "quantity": 18}, {"product": "B", "quantity": 7}],
}
TOOL = {
    "name": "query_dataset",
    "description": "查询示例销售金额或库存数量",
    "inputSchema": {
        "type": "object",
        "properties": {"dataset": {"type": "string", "enum": list(DATA)}},
        "required": ["dataset"],
        "additionalProperties": False,
    },
}


def respond(method, params):
    if method == "initialize":
        return {
            "protocolVersion": params["protocolVersion"],
            "capabilities": {"tools": {}},
            "serverInfo": {"name": "business-data", "version": "0.1.0"},
        }
    if method == "ping":
        return {}
    if method == "tools/list":
        return {"tools": [TOOL]}
    if method == "tools/call":
        dataset = (params.get("arguments") or {}).get("dataset")
        if params.get("name") != TOOL["name"] or dataset not in DATA:
            return {"isError": True, "content": [{"type": "text", "text": "请选择销售或库存"}]}
        result = {"dataset": dataset, "rows": DATA[dataset], "row_count": len(DATA[dataset])}
        return {"content": [{"type": "text", "text": json.dumps(result)}]}
    return None


for line in sys.stdin:
    request = json.loads(line)
    if "id" not in request:
        continue
    reply = {"jsonrpc": "2.0", "id": request["id"]}
    try:
        result = respond(request["method"], request.get("params", {}))
        if result is None:
            reply["error"] = {"code": -32601, "message": "不支持此操作"}
        else:
            reply["result"] = result
    except (KeyError, ValueError, TypeError, AttributeError):
        reply["error"] = {"code": -32602, "message": "请检查输入内容"}
    print(json.dumps(reply, ensure_ascii=False), flush=True)
