import requests
import time

BASE_URL = "http://localhost:3000/api/player/event"


def send_event(session_id, user_id, event_type, event_id, position, quality="1080p", offset_ms=0):
    base_time = 1739215935123 + offset_ms  # 2025-02-10T19:32:15.123Z
    payload = {
        "sessionId": session_id,
        "userId": user_id,
        "eventType": event_type,
        "eventId": event_id,
        "eventTimestamp": time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime(base_time / 1000)),
        "receivedAt": time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime((base_time + 300) / 1000)),
        "payload": {
            "eventId": event_id,
            "position": position,
            "quality": quality,
        },
    }
    resp = requests.post(BASE_URL, json=payload)
    print(f"  [{resp.status_code}] {event_type:15s} session={session_id} position={position}")
    return resp


def main():
    event_id = "event-2026-wrestling-finals"

    # --- Session 1: full watch with a pause ---
    print("\n=== Session 1 (user-100): full watch with pause ===")
    send_event("sess-001", "user-100", "start",        event_id, 0,      offset_ms=0)
    send_event("sess-001", "user-100", "heartbeat",     event_id, 30,     offset_ms=30000)
    send_event("sess-001", "user-100", "heartbeat",     event_id, 60,     offset_ms=60000)
    send_event("sess-001", "user-100", "pause",         event_id, 75,     offset_ms=75000)
    send_event("sess-001", "user-100", "resume",        event_id, 95,     offset_ms=95000)
    send_event("sess-001", "user-100", "heartbeat",     event_id, 120,    offset_ms=120000)
    send_event("sess-001", "user-100", "end",           event_id, 180,    offset_ms=180000)

    # --- Session 2: watch with buffering ---
    print("\n=== Session 2 (user-200): watch with buffering ===")
    send_event("sess-002", "user-200", "start",         event_id, 0,      offset_ms=0)
    send_event("sess-002", "user-200", "heartbeat",     event_id, 30,     offset_ms=30000)
    send_event("sess-002", "user-200", "buffer_start",  event_id, 45,     offset_ms=45000)
    send_event("sess-002", "user-200", "buffer_end",    event_id, 45,     offset_ms=55000)
    send_event("sess-002", "user-200", "heartbeat",     event_id, 80,     offset_ms=85000)
    send_event("sess-002", "user-200", "end",           event_id, 120,    offset_ms=120000)

    # --- Session 3: quality change with multiple buffer periods ---
    print("\n=== Session 3 (user-300): quality change + multiple buffers ===")
    send_event("sess-003", "user-300", "start",           event_id, 0,    offset_ms=0)
    send_event("sess-003", "user-300", "heartbeat",       event_id, 30,   offset_ms=30000)
    send_event("sess-003", "user-300", "buffer_start",    event_id, 35,   offset_ms=35000)
    send_event("sess-003", "user-300", "buffer_end",      event_id, 35,   offset_ms=40000)
    send_event("sess-003", "user-300", "quality_change",  event_id, 50,   offset_ms=50000, quality="720p")
    send_event("sess-003", "user-300", "heartbeat",       event_id, 60,   offset_ms=60000)
    send_event("sess-003", "user-300", "buffer_start",    event_id, 70,   offset_ms=70000)
    send_event("sess-003", "user-300", "buffer_end",      event_id, 70,   offset_ms=78000)
    send_event("sess-003", "user-300", "heartbeat",       event_id, 80,   offset_ms=80000)
    send_event("sess-003", "user-300", "end",             event_id, 100,  offset_ms=100000)

    # --- Session 4: still active (no end event, recent heartbeats) ---
    print("\n=== Session 4 (user-400): currently active ===")
    now_ms = int(time.time() * 1000)
    send_event("sess-004", "user-400", "start",      event_id, 0,    offset_ms=0)
    send_event("sess-004", "user-400", "heartbeat",  event_id, 30,   offset_ms=now_ms - 1739215935123 - 10000)
    send_event("sess-004", "user-400", "heartbeat",  event_id, 60,   offset_ms=now_ms - 1739215935123)

    # --- Session 5: active but paused ---
    print("\n=== Session 5 (user-500): active but paused ===")
    send_event("sess-005", "user-500", "start",      event_id, 0,    offset_ms=0)
    send_event("sess-005", "user-500", "heartbeat",  event_id, 30,   offset_ms=now_ms - 1739215935123 - 20000)
    send_event("sess-005", "user-500", "pause",      event_id, 45,   offset_ms=now_ms - 1739215935123 - 5000)
    send_event("sess-005", "user-500", "heartbeat",  event_id, 45,   offset_ms=now_ms - 1739215935123)

    # --- Session 7: currently buffering (active, no buffer_end yet) ---
    print("\n=== Session 7 (user-700): currently buffering ===")
    send_event("sess-007", "user-700", "start",         event_id, 0,    offset_ms=now_ms - 1739215935123 - 60000)
    send_event("sess-007", "user-700", "heartbeat",     event_id, 30,   offset_ms=now_ms - 1739215935123 - 30000)
    send_event("sess-007", "user-700", "buffer_start",  event_id, 40,   offset_ms=now_ms - 1739215935123 - 10000)
    send_event("sess-007", "user-700", "heartbeat",     event_id, 40,   offset_ms=now_ms - 1739215935123)

    # --- Session 8: buffered then stopped (buffer_end + expired heartbeat) ---
    print("\n=== Session 8 (user-800): buffer_end with expired heartbeat (stopped) ===")
    send_event("sess-008", "user-800", "start",         event_id, 0,    offset_ms=0)
    send_event("sess-008", "user-800", "heartbeat",     event_id, 30,   offset_ms=30000)
    send_event("sess-008", "user-800", "buffer_start",  event_id, 45,   offset_ms=45000)
    send_event("sess-008", "user-800", "buffer_end",    event_id, 45,   offset_ms=55000)
    send_event("sess-008", "user-800", "heartbeat",     event_id, 50,   offset_ms=60000)

    # --- Session 6: long-running, sends heartbeats every 30s for 15 minutes ---
    print("\n=== Session 6 (user-600): 15-minute heartbeat session ===")
    send_event("sess-006", "user-600", "start", event_id, 0, offset_ms=now_ms - 1739215935123)
    for i in range(1, 31):  # 30 heartbeats, one every 30s = 15 minutes
        position = i * 30
        delay_ms = i * 30000
        send_event("sess-006", "user-600", "heartbeat", event_id, position, offset_ms=now_ms - 1739215935123 + delay_ms)
        time.sleep(30)

    # --- Test the GET endpoints ---
    print("\n=== Testing GET endpoints ===")

    resp = requests.get(f"http://localhost:3000/api/events/{event_id}/active-sessions")
    print(f"\nActive sessions for {event_id}:")
    print(f"  {resp.json()}")

    for sid in ["sess-001", "sess-003", "sess-004", "sess-005", "sess-006", "sess-007", "sess-008"]:
        resp = requests.get(f"http://localhost:3000/api/sessions/{sid}")
        print(f"\nSession details for {sid}:")
        print(f"  {resp.json()}")


if __name__ == "__main__":
    main()
