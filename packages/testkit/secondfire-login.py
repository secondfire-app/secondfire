"""Drive the bot's real network gate against the offline Playwright tab."""
import json
from pathlib import Path
import sys

computer = Path(__file__).resolve().parents[2] / "infra/sandboxes/computer"
sys.path[:0] = [str(computer), str(computer / "secondfire-freefall")]
import page_host
import page_secrets

spec = json.load(sys.stdin)
client = page_host.LoginClient(int(sys.argv[1]))
try:
    session = page_secrets.attach(client, sys.argv[2])
    frame = page_secrets.main_frame(client, session)["id"]
    world = client.call("Page.createIsolatedWorld", {"frameId": frame, "worldName": "login-test"},
                        session_id=session)["executionContextId"]

    def click():
        return page_secrets.call_with(client, session, world, page_host.LOGIN_TARGET, "execute", spec)

    try:
        result = client.submit(session, frame, spec["site"] + "/session", spec["values"],
                               spec["expiresAt"], lambda _: None, click)
    except ValueError:
        result = False
    print(json.dumps(result))
finally:
    client.close()
