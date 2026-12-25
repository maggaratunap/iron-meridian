"""Iron Meridian two-pilot rooms. Run with python server.py."""
import json
import math
import os
import secrets
import time
from urllib.parse import urlsplit
from pathlib import Path

from aiohttp import WSMsgType, web

DIST = Path(__file__).resolve().parent / "dist"
ROOMS = {}
MAPS = {"base", "city", "space"}
LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
WEAPONS = {"beam": (10, .24, 330), "pulse": (18, .49, 350),
           "blade": (32, .44, 42), "fists": (24, .40, 32)}


def number(value, limit=10000):
    return type(value) in (float, int) and math.isfinite(value) and abs(value) <= limit


def vector(value):
    return isinstance(value, list) and len(value) == 3 and all(number(x, 1200) for x in value)


def valid_pose(msg):
    return all(vector(msg.get(k)) for k in ("pos", "vel")) and all(
        number(msg.get(k)) for k in ("yaw", "bank", "eye")
    )


def valid_world(msg):
    contacts = msg.get("contacts")
    if not isinstance(contacts, list) or len(contacts) > 48:
        return False
    for e in contacts:
        if not isinstance(e, dict) or not all(vector(e.get(k)) for k in ("pos", "vel")):
            return False
        if not all(number(e.get(k)) for k in ("id", "yaw", "pitch", "bank", "gait", "hp",
                                               "maxHP", "home", "lock", "windup")):
            return False
        if e.get("phase") not in (None, "approach", "windup", "charge", "recover"):
            return False
    for k in ("missiles", "waves"):
        if not isinstance(msg.get(k), list) or len(msg[k]) > 24:
            return False
        for item in msg[k]:
            if not isinstance(item, dict) or not vector(item.get("pos")):
                return False
            if k == "missiles" and not vector(item.get("dir")):
                return False
            if k == "waves" and not number(item.get("radius")):
                return False
    return number(msg.get("reserve"), 50) and number(msg.get("armor"), 100)


class Room:
    def __init__(self, code, kind, level, host):
        self.code, self.kind, self.level = code, kind, level
        self.players = [host]
        self.epoch = 0
        self.finished = False

    async def broadcast(self, packet):
        for ws in self.players.copy():
            if not ws.closed:
                await ws.send_json(packet)

    async def start(self):
        self.epoch += 1
        self.finished = False
        self.hp = [100, 100]
        self.poses = [None, None]
        self.last_hit = [0, 0]
        await self.broadcast(dict(type="start", epoch=self.epoch, kind=self.kind, level=self.level))

    async def receive(self, seat, msg):
        if len(self.players) != 2 or msg.get("epoch") != self.epoch:
            return
        kind = msg.get("type")
        if kind == "replay" and seat == 0 and self.finished:
            if self.kind == "coop" and msg.get("level") in MAPS:
                self.level = msg["level"]
            await self.start()
            return
        if self.finished:
            return
        other = 1 - seat
        peer = self.players[other]
        if kind == "pose" and valid_pose(msg):
            self.poses[seat] = msg["pos"]
        elif kind == "fx" and vector(msg.get("a")) and vector(msg.get("b")):
            pass
        elif kind == "world" and self.kind == "coop" and seat == 0 and valid_world(msg):
            pass
        elif kind == "impact" and msg.get("weapon") in WEAPONS and vector(msg.get("at")):
            origin = self.poses[seat]
            damage, delay, reach = WEAPONS[msg["weapon"]]
            if origin is None or math.dist(origin, msg["at"]) > reach:
                return
            if self.kind == "coop":
                if seat != 1 or type(msg.get("id")) != int or not 0 <= msg["id"] < 48:
                    return
            else:
                target = self.poses[other]
                now = time.monotonic()
                if target is None or math.dist(target, msg["at"]) > 20 or now-self.last_hit[seat] < delay:
                    return
                self.last_hit[seat] = now
                self.hp[other] = max(0, self.hp[other] - damage)
                self.finished = self.hp[other] == 0
                await self.broadcast(dict(type="hulls", hp=self.hp, epoch=self.epoch))
                if self.finished:
                    await self.broadcast(dict(type="result", winner=seat, epoch=self.epoch))
                return
        elif kind == "finish" and self.kind == "coop" and seat == 0 and type(msg.get("win")) == bool:
            self.finished = True
            await self.broadcast(dict(type="result", win=msg["win"], epoch=self.epoch))
            return
        else:
            return
        await peer.send_json(msg)


async def socket(request):
    origin = request.headers.get("Origin")
    if origin and urlsplit(origin).netloc not in (request.host, "iron-meridian-ypbf.onrender.com"):
        raise web.HTTPForbidden()
    ws = web.WebSocketResponse(heartbeat=20, max_msg_size=32768, compress=False)
    await ws.prepare(request)
    room = None
    budget, last = 80.0, time.monotonic()
    try:
        async for packet in ws:
            if packet.type != WSMsgType.TEXT:
                break
            now = time.monotonic()
            budget = min(80.0, budget + (now - last) * 40) - 1
            last = now
            if budget < 0:
                break
            try:
                msg = json.loads(packet.data)
                if not isinstance(msg, dict):
                    break
                if room is not None:
                    await room.receive(seat, msg)
                    continue
                action = msg.get("type")
                if action == "create" and msg.get("kind") in ("coop", "vs") and msg.get("level") in MAPS:
                    if len(ROOMS) >= 256:
                        await ws.send_json(dict(type="error", message="All rooms are busy. Try again shortly."))
                        break
                    code = "".join(secrets.choice(LETTERS) for _ in range(6))
                    while code in ROOMS:
                        code = "".join(secrets.choice(LETTERS) for _ in range(6))
                    room = ROOMS[code] = Room(code, msg["kind"], msg["level"], ws)
                    seat = 0
                elif action == "join":
                    match = ROOMS.get(str(msg.get("code", "")).upper())
                    if match is None or len(match.players) != 1:
                        await ws.send_json(dict(type="error", message="Room is full or unavailable. Check the code."))
                        break
                    room, seat = match, 1
                    room.players.append(ws)
                else:
                    break
                await ws.send_json(dict(type="room", code=room.code, seat=seat, kind=room.kind, level=room.level))
                if seat == 1:
                    await room.start()
            except (ValueError, TypeError, ConnectionError):
                break
    finally:
        if room and ROOMS.pop(room.code, None) is room:
            for peer in room.players:
                if peer is not ws and not peer.closed:
                    try:
                        await peer.send_json(dict(type="end", message="Other pilot disconnected. Room closed."))
                    finally:
                        await peer.close()
    return ws


async def health(request):
    return web.Response(text="ready")


async def index(request):
    return web.FileResponse(DIST / "index.html")


if __name__ == "__main__":
    app = web.Application()
    app.router.add_get("/healthz", health)
    app.router.add_get("/rooms", socket)
    app.router.add_get("/", index)
    app.router.add_static("/", DIST)
    web.run_app(app, port=int(os.environ.get("PORT", "8080")))
