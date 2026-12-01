'use strict';

const path = require('path');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const { Server } = require('socket.io');

const PORT = process.env.PORT || 3000;

const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 1e7, cors: { origin: '*' } });

const sessions = new Map();
const makeId = () => crypto.randomBytes(4).toString('hex');

setInterval(() => {
  const now = Date.now();
  for (const [id, s] of sessions) {
    if (now - s.created > 6 * 3600e3 && s.viewers === 0 && s.sharers === 0) sessions.delete(id);
  }
}, 60e3).unref();

app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

app.get('/new', (req, res) => {
  let id;
  do { id = makeId(); } while (sessions.has(id));
  sessions.set(id, { created: Date.now(), viewers: 0, sharers: 0 });
  res.redirect('/watch/' + id);
});

app.get('/watch/:id', (req, res) => {
  if (!sessions.has(req.params.id)) return res.redirect('/new');
  res.sendFile(path.join(__dirname, 'public', 'watch.html'));
});

app.get('/:id', (req, res) => {
  if (!sessions.has(req.params.id)) return res.redirect('/new');
  res.sendFile(path.join(__dirname, 'public', 'share.html'));
});

io.on('connection', (socket) => {
  socket.on('join', ({ room, role }) => {
    const s = sessions.get(room);
    if (!s) return socket.emit('dead');

    socket.join(room);
    socket.data.room = room;
    socket.data.role = role;

    if (role === 'viewer') s.viewers++;
    else s.sharers++;

    socket.to(room).emit('peer', { role, event: 'joined' });

    if (role === 'sharer') {
      socket.emit('peer', { role: 'viewer', event: s.viewers > 0 ? 'present' : 'waiting' });
    }
  });

  socket.on('signal', ({ room, data }) => {
    if (!room) return;
    socket.to(room).emit('signal', data);
  });

  socket.on('disconnect', () => {
    const { room, role } = socket.data;
    if (!room) return;
    const s = sessions.get(room);
    if (s) {
      if (role === 'viewer') s.viewers = Math.max(0, s.viewers - 1);
      else s.sharers = Math.max(0, s.sharers - 1);
    }
    socket.to(room).emit('peer', { role, event: 'left' });
  });
});

server.listen(PORT, () => console.log('mirror running on ' + PORT));
