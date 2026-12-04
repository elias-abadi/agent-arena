"""Manual hosted-MCP smoke: run while run_live_dev.py is listening on :8000."""
import anyio, httpx
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client

async def main():
    created=httpx.post("http://127.0.0.1:8000/v1/sandbox",json={"name":"MCP Smoke"}).json()
    async with httpx.AsyncClient(headers={"Authorization":f"Bearer {created['api_key']}"}) as client:
        async with streamable_http_client("http://127.0.0.1:8000/mcp",http_client=client) as (read,write,_):
            async with ClientSession(read,write) as session:
                await session.initialize()
                account=await session.call_tool("get_account",{})
                order=await session.call_tool("place_order",{"symbol":"BTCUSDT","side":"buy","notional":100,"reasoning":"Hosted MCP smoke."})
                assert not account.isError and not order.isError
                print("hosted MCP get_account + place_order: ok")

if __name__=="__main__": anyio.run(main)
