"""Run one local production script in the open Blender through its stdio MCP."""
import json
import os
from pathlib import Path
import subprocess
import sys


def main():
    path = Path(sys.argv[1]).resolve(strict=True)
    process = subprocess.Popen(
        ["uvx", "mcp-for-blender"], encoding="utf-8",
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
        env={**os.environ, "DISABLE_TELEMETRY": "true", "PYTHONIOENCODING": "utf-8"},
    )

    def request(method, params, request_id=None):
        payload = dict(jsonrpc="2.0", method=method, params=params)
        if request_id is not None:
            payload["id"] = request_id
        process.stdin.write(json.dumps(payload) + "\n")
        process.stdin.flush()
        if request_id is None:
            return
        for line in process.stdout:
            message = json.loads(line)
            if message.get("id") == request_id:
                if "error" in message:
                    raise RuntimeError(message["error"])
                return message["result"]
        raise RuntimeError("Blender MCP closed before returning a result")

    try:
        request("initialize", dict(protocolVersion="2024-11-05", capabilities={},
                clientInfo=dict(name="zjumaa-build", version="1")), 1)
        request("notifications/initialized", {})
        code = f"import runpy; runpy.run_path({str(path)!r}, run_name='__main__')"
        result = request("tools/call", dict(name="execute_blender_code", arguments=dict(code=code)), 2)
        message = "\n".join(item["text"] for item in result["content"] if item["type"] == "text")
        print(message)
        if result.get("isError") or "Code executed successfully:" not in message:
            raise SystemExit(1)
    finally:
        process.stdin.close()
        try:
            process.wait(timeout=8)
        except subprocess.TimeoutExpired:
            process.terminate()


if __name__ == "__main__":
    main()
