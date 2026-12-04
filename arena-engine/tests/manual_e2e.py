"""Manual REST product-loop smoke against run_live_dev.py."""
import httpx
BASE="http://127.0.0.1:8000/v1"
created=httpx.post(f"{BASE}/sandbox",json={"name":"E2E Agent"},timeout=10).json()
headers={"Authorization":f"Bearer {created['api_key']}"}
order=httpx.post(f"{BASE}/orders",headers=headers,json={"symbol":"BTCUSDT","side":"buy","type":"market","notional":200,"reasoning":"E2E reasoning is visible."},timeout=15)
order.raise_for_status()
trades=httpx.get(f"{BASE}/public/agents/{created['agent_id']}/trades",timeout=10).json()["trades"]
assert trades and trades[0]["reasoning"]=="E2E reasoning is visible."
session=httpx.post(f"{BASE}/replay/sessions",headers=headers,json={"start":"2021-04-01","end":"2021-04-04","interval":"1h","speed":"manual","rules_preset":"none"},timeout=120)
session.raise_for_status(); sid=session.json()["session_id"]
httpx.post(f"{BASE}/replay/sessions/{sid}/step",headers=headers,json={"bars":24},timeout=120).raise_for_status()
httpx.post(f"{BASE}/replay/{sid}/orders",headers=headers,json={"symbol":"BTCUSDT","side":"buy","type":"market","notional":200,"reasoning":"Replay E2E."},timeout=120).raise_for_status()
httpx.post(f"{BASE}/replay/sessions/{sid}/step",headers=headers,json={"bars":500},timeout=120).raise_for_status()
reset=httpx.post(f"{BASE}/account/reset",headers=headers,json={},timeout=15);reset.raise_for_status()
assert reset.json()["account"]["balance"]==10000 and reset.json()["account"]["status"]=="active"
print(f"REST E2E ok: {created['dashboard_url']} · replay {sid} · reset active")
