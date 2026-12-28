const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' }
});

const PORT = process.env.PORT || 3000;
const MAX_PLAYERS = 50;
const MAP_SIZE = 2000;

app.use(express.static(path.join(__dirname, 'public')));

const players = {};
const bullets = [];
let safeZone = { x: MAP_SIZE / 2, y: MAP_SIZE / 2, r: MAP_SIZE * 0.65 };

// Colores aleatorios para diferenciar jugadores
function randomColor() {
  const colors = ['#f97316', '#38bdf8', '#a855f7', '#eab308', '#ec4899', '#14b8a6', '#f43f5e'];
  return colors[Math.floor(Math.random() * colors.length)];
}

io.on('connection', (socket) => {
  if (Object.keys(players).length >= MAX_PLAYERS) {
    socket.emit('roomFull', { message: 'La sala está llena (50/50 jugadores).' });
    socket.disconnect();
    return;
  }

  console.log(`Jugador conectado: ${socket.id}`);

  // Spawn aleatorio dentro del mapa
  players[socket.id] = {
    id: socket.id,
    name: `Soldado-${Math.floor(Math.random() * 999)}`,
    x: 200 + Math.random() * (MAP_SIZE - 400),
    y: 200 + Math.random() * (MAP_SIZE - 400),
    angle: 0,
    hp: 100,
    kills: 0,
    alive: true,
    color: randomColor()
  };

  socket.emit('init', {
    id: socket.id,
    mapSize: MAP_SIZE,
    players,
    safeZone
  });

  socket.broadcast.emit('playerJoined', players[socket.id]);

  // Movimiento en tiempo real
  socket.on('move', (data) => {
    const p = players[socket.id];
    if (!p || !p.alive) return;
    p.x = Math.max(20, Math.min(MAP_SIZE - 20, data.x));
    p.y = Math.max(20, Math.min(MAP_SIZE - 20, data.y));
    p.angle = data.angle;
  });

  // Cambio de nombre opcional
  socket.on('setName', (name) => {
    if (players[socket.id] && typeof name === 'string') {
      players[socket.id].name = name.slice(0, 14) || players[socket.id].name;
    }
  });

  // Disparar en tiempo real
  socket.on('shoot', (data) => {
    const p = players[socket.id];
    if (!p || !p.alive) return;
    const speed = 16;
    bullets.push({
      id: `${socket.id}-${Date.now()}-${Math.random()}`,
      ownerId: socket.id,
      x: p.x + Math.cos(data.angle) * 20,
      y: p.y + Math.sin(data.angle) * 20,
      vx: Math.cos(data.angle) * speed,
      vy: Math.sin(data.angle) * speed,
      life: 55
    });
  });

  // Reaparecer tras morir
  socket.on('respawn', () => {
    const p = players[socket.id];
    if (!p) return;
    p.x = 200 + Math.random() * (MAP_SIZE - 400);
    p.y = 200 + Math.random() * (MAP_SIZE - 400);
    p.hp = 100;
    p.alive = true;
  });

  socket.on('disconnect', () => {
    console.log(`Jugador desconectado: ${socket.id}`);
    delete players[socket.id];
    io.emit('playerLeft', socket.id);
  });
});

// Bucle del servidor (30 veces por segundo)
setInterval(() => {
  // Actualizar balas y colisiones
  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i];
    b.x += b.vx;
    b.y += b.vy;
    b.life--;

    if (b.life <= 0 || b.x < 0 || b.x > MAP_SIZE || b.y < 0 || b.y > MAP_SIZE) {
      bullets.splice(i, 1);
      continue;
    }

    for (const id in players) {
      const p = players[id];
      if (!p.alive || id === b.ownerId) continue;
      const dist = Math.hypot(b.x - p.x, b.y - p.y);
      if (dist < 18) {
        p.hp -= 20;
        bullets.splice(i, 1);
        if (p.hp <= 0) {
          p.hp = 0;
          p.alive = false;
          if (players[b.ownerId]) players[b.ownerId].kills++;
          io.emit('playerEliminated', {
            victimId: id,
            victimName: p.name,
            killerName: players[b.ownerId] ? players[b.ownerId].name : 'Zona'
          });
        }
        break;
      }
    }
  }

  // Encoger zona segura lentamente
  if (safeZone.r > 180) {
    safeZone.r -= 0.15;
  } else {
    safeZone.r = MAP_SIZE * 0.65;
  }

  // Enviar estado a todos los jugadores
  io.emit('state', {
    players,
    bullets,
    safeZone
  });
}, 1000 / 30);

server.listen(PORT, () => {
  console.log(`Servidor corriendo en el puerto ${PORT}`);
});
