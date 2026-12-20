const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
app.get("/health", (_req, res) => res.json({ ok: true, service: "babushkiny-multiplayer" }));
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*", methods: ["GET", "POST"] },
  pingInterval: 25000,
  pingTimeout: 20000
});

const rooms = new Map();
const cleanName = value => String(value || "").trim().replace(/\s+/g, " ").slice(0, 28);
const roomList = () => [...rooms.entries()]
  .filter(([, players]) => players.size)
  .map(([name, players]) => ({ name, count: players.size }))
  .sort((a, b) => a.name.localeCompare(b.name, "ru"));

function publishRooms() { io.emit("rooms:list", roomList()); }
function leaveRoom(socket) {
  const name = socket.data.room;
  if (!name) return;
  const players = rooms.get(name);
  if (players) {
    players.delete(socket.id);
    if (!players.size) rooms.delete(name);
    else io.to(name).emit("room:players", [...players.values()]);
  }
  socket.leave(name);
  socket.data.room = null;
  publishRooms();
}
function joinRoom(socket, rawName) {
  const name = cleanName(rawName);
  if (!name) return socket.emit("room:error", "Введите название комнаты.");
  if (!socket.data.player) socket.data.player = { id: socket.id, name: "Игрок" };
  leaveRoom(socket);
  if (!rooms.has(name)) rooms.set(name, new Map());
  socket.join(name);
  socket.data.room = name;
  const players = rooms.get(name);
  players.set(socket.id, { ...socket.data.player, id: socket.id });
  socket.emit("room:joined", { name, id: socket.id });
  socket.emit("room:players", [...players.values()]);
  socket.to(name).emit("room:players", [...players.values()]);
  publishRooms();
}

io.on("connection", socket => {
  socket.emit("rooms:list", roomList());
  socket.on("rooms:request", () => socket.emit("rooms:list", roomList()));
  socket.on("room:create", ({ name, playerName } = {}) => {
    socket.data.player = { name: cleanName(playerName) || "Игрок" };
    joinRoom(socket, name);
  });
  socket.on("room:join", ({ name, playerName } = {}) => {
    socket.data.player = { name: cleanName(playerName) || "Игрок" };
    joinRoom(socket, name);
  });
  socket.on("player:update", state => {
    const room = socket.data.room;
    if (!room || !rooms.has(room) || !state || typeof state !== "object") return;
    const safe = {
      id: socket.id,
      name: socket.data.player?.name || "Игрок",
      x: Number(state.x) || 0,
      y: Number(state.y) || 0,
      z: Number(state.z) || 0,
      rotation: Number(state.rotation) || 0,
      color: ["red", "blue", "green", "yellow"].includes(state.color) ? state.color : "red",
      world: ["meadow", "lake", "village", "mountain", "seaside", "autumn"].includes(state.world) ? state.world : "meadow"
    };
    rooms.get(room).set(socket.id, safe);
    socket.to(room).emit("player:update", safe);
  });
  socket.on("room:leave", () => leaveRoom(socket));
  socket.on("disconnect", () => leaveRoom(socket));
});

const port = process.env.PORT || 3000;
server.listen(port, "0.0.0.0", () => console.log("Multiplayer server listening on " + port));
