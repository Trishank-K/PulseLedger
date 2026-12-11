from datetime import datetime, timezone
from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from app.realtime import ws_manager

router = APIRouter(tags=["realtime"])


@router.websocket("/ws/live")
async def live_stream(websocket: WebSocket) -> None:
    await ws_manager.connect(websocket)
    try:
        while True:
            message = await websocket.receive_text()
            if message.strip().lower() == "ping":
                await websocket.send_json(
                    {
                        "type": "system.pong",
                        "payload": {
                            "connected_clients": ws_manager.active_count,
                            "server_time": datetime.now(timezone.utc).isoformat(),
                        },
                        "emitted_at": datetime.now(timezone.utc).isoformat(),
                    }
                )
    except WebSocketDisconnect:
        await ws_manager.disconnect(websocket)
    except Exception:
        await ws_manager.disconnect(websocket)
