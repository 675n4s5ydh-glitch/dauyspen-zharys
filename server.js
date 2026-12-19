const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });
app.use(express.static(path.join(__dirname, "public")));

const rooms = new Map();
const MAX_PLAYERS = 30;
const FINISH = 1000;

function code() {
  return crypto.randomBytes(3).toString("hex").toUpperCase();
}
function publicRoom(room) {
  return {
    code: room.code,
    status: room.status,
    players: [...room.players.values()].map(p => ({
      id: p.id, name: p.name, car: p.car, color: p.color,
      position: Math.round(p.position), volume: Math.round(p.volume)
    })),
    winner: room.winner
  };
}
function broadcast(room) {
  io.to(room.code).emit("state", publicRoom(room));
}
function createRoom() {
  let c;
  do { c = code(); } while (rooms.has(c));
  const room = { code: c, status: "lobby", players: new Map(), winner: null, timer: null };
  rooms.set(c, room);
  return room;
}

io.on("connection", socket => {
  socket.on("host:create", (_, cb) => {
    const room = createRoom();
    socket.join(room.code);
    socket.data.room = room.code;
    socket.data.host = true;
    cb && cb({ ok: true, code: room.code });
    broadcast(room);
  });

  socket.on("host:join", ({ code: c }, cb) => {
    const room = rooms.get(String(c || "").toUpperCase());
    if (!room) return cb && cb({ ok: false, error: "Ойын бөлмесі табылмады." });
    socket.join(room.code);
    socket.data.room = room.code;
    socket.data.host = true;
    cb && cb({ ok: true, code: room.code });
    broadcast(room);
  });

  socket.on("player:join", ({ code: c, name, car }, cb) => {
    const room = rooms.get(String(c || "").toUpperCase());
    if (!room) return cb && cb({ ok: false, error: "Бөлме коды қате немесе ойын жабылған." });
    if (room.status !== "lobby") return cb && cb({ ok: false, error: "Жарыс басталып кетті." });
    if (room.players.size >= MAX_PLAYERS) return cb && cb({ ok: false, error: "Орын жоқ (ең көбі 30 адам)." });
    const cleanName = String(name || "").trim().slice(0, 22);
    const cleanCar = String(car || "").trim().slice(0, 22);
    if (!cleanName || !cleanCar) return cb && cb({ ok: false, error: "Атыңыз бен көлік атауын енгізіңіз." });
    const colors = ["#ff5c5c","#42c8ff","#ffd447","#65df8e","#bd8cff","#ff8ac7","#ff9d42"];
    const player = { id: socket.id, name: cleanName, car: cleanCar, color: colors[room.players.size % colors.length], position: 0, volume: 0, lastVoice: Date.now() };
    room.players.set(socket.id, player);
    socket.join(room.code);
    socket.data.room = room.code;
    socket.data.player = true;
    cb && cb({ ok: true });
    broadcast(room);
  });

  socket.on("player:voice", ({ level }) => {
    const room = rooms.get(socket.data.room);
    if (!room || room.status !== "racing" || !socket.data.player) return;
    const p = room.players.get(socket.id);
    if (!p) return;
    const v = Math.max(0, Math.min(100, Number(level) || 0));
    p.volume = v;
    p.lastVoice = Date.now();
    // A voice level above the noise threshold moves the car forward.
    if (v > 13) p.position = Math.min(FINISH, p.position + Math.pow((v - 13) / 87, 1.35) * 13);
    if (p.position >= FINISH && !room.winner) {
      room.winner = { name: p.name, car: p.car };
      room.status = "finished";
      clearInterval(room.timer);
      room.timer = null;
    }
  });

  socket.on("host:start", ({ code: c }, cb) => {
    const room = rooms.get(String(c || "").toUpperCase());
    if (!room || !socket.data.host || socket.data.room !== room.code) return cb && cb({ ok: false });
    if (room.players.size < 1) return cb && cb({ ok: false, error: "Алдымен қатысушылар қосылсын." });
    room.players.forEach(p => { p.position = 0; p.volume = 0; });
    room.winner = null;
    room.status = "racing";
    broadcast(room);
    room.timer = setInterval(() => {
      const now = Date.now();
      room.players.forEach(p => { if (now - p.lastVoice > 700) p.volume = 0; });
      broadcast(room);
    }, 100);
    cb && cb({ ok: true });
  });

  socket.on("host:reset", ({ code: c }, cb) => {
    const room = rooms.get(String(c || "").toUpperCase());
    if (!room || !socket.data.host || socket.data.room !== room.code) return cb && cb({ ok: false });
    clearInterval(room.timer);
    room.timer = null;
    room.status = "lobby";
    room.winner = null;
    room.players.forEach(p => { p.position = 0; p.volume = 0; });
    broadcast(room);
    cb && cb({ ok: true });
  });

  socket.on("disconnect", () => {
    const room = rooms.get(socket.data.room);
    if (room && socket.data.player) {
      room.players.delete(socket.id);
      broadcast(room);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Dauyspen Zharys listening on ${PORT}`));
