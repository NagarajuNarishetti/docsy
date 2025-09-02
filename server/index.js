const express = require('express');
const http = require('http');
const cors = require('cors');
const session = require('express-session');
require('dotenv').config();

// MongoDB connection
const connectMongoDB = require('./config/mongodb');
connectMongoDB();

// MinIO connection
const { initMinio } = require('./config/minio');
initMinio();

const pool = require('./config/db'); // PostgreSQL for user/media metadata
const { initKeycloak, memoryStore } = require('./middleware/keycloak');

// Yjs WebSocket setup
let setupWSConnection;
try {
  setupWSConnection = require('y-websocket/bin/utils').setupWSConnection;
} catch (error) {
  console.error('Failed to load y-websocket utils:', error);
  setupWSConnection = () => {
    console.warn('Yjs WebSocket setup not available');
  };
}
const WebSocket = require('ws');



const app = express();
const server = http.createServer(app);
const io = require('socket.io')(server, {
  cors: {
    origin: ["http://localhost:3000", "http://localhost:3001"],
    methods: ["GET", "POST"]
  }
});

// Create WebSocket server for Yjs on a different path
const wss = new WebSocket.Server({
  noServer: true,
  perMessageDeflate: false,
  clientTracking: true
});

// Handle Yjs WebSocket connections
wss.on('connection', (conn, req) => {
  try {
    setupWSConnection(conn, req);
  } catch (error) {
    console.error('WebSocket connection error:', error);
    conn.close();
  }
});

// Handle WebSocket errors
wss.on('error', (error) => {
  console.error('WebSocket server error:', error);
});

// Handle WebSocket upgrade requests
server.on('upgrade', (request, socket, head) => {
  const pathname = request.url;

  if (pathname.startsWith('/yjs')) {
    // Handle Yjs WebSocket connections
    try {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    } catch (error) {
      console.error('Yjs WebSocket upgrade error:', error);
      socket.destroy();
    }
  } else {
    // Let Socket.IO handle other WebSocket connections
    // Don't destroy the socket, let Socket.IO handle it
  }
});

// index.js
app.set('io', io);
app.use(cors());
app.use(express.json());
app.use(session({
  secret: 'someSecret',
  resave: false,
  saveUninitialized: true,
  store: memoryStore
}));

// Initialize Keycloak
const keycloak = initKeycloak();
app.use(keycloak.middleware());

// Import routes
const usersRoutes = require('./routes/users');
const mediaRoutes = require('./routes/media');
const commentsRoutes = require('./routes/comments');
const annotationsRoutes = require('./routes/annotations');

const mediaSharedRoutes = require('./routes/mediaShared');
const orgInvitesRoutes = require('./routes/orgInvites');
const organizationsRoutes = require('./routes/organizations');



app.use('/media-shared', mediaSharedRoutes);
app.use('/users', usersRoutes);
app.use('/media', mediaRoutes);
app.use('/comments', commentsRoutes);
app.use('/annotations', annotationsRoutes);

app.use('/uploads', express.static('uploads'));
app.use('/org-invites', orgInvitesRoutes);
app.use('/organizations', organizationsRoutes);



// Socket.IO logic
io.on('connection', (socket) => {
  console.log('🔗 User connected:', socket.id);



  // Existing media-related socket handlers
  socket.on('join-media', (mediaId) => {
    socket.join(mediaId);
    console.log(`📺 User ${socket.id} joined media room: ${mediaId}`);
  });

  socket.on('new-comment', ({ mediaId, comment }) => {
    console.log('💬 Broadcasting comment to room:', mediaId);
    socket.to(mediaId).emit('new-comment', comment);
  });

  socket.on('new-annotation', ({ mediaId, annotation }) => {
    console.log('📍 Broadcasting annotation to room:', mediaId);
    socket.to(mediaId).emit('new-annotation', annotation);
  });

  socket.on('disconnect', () => {
    console.log('❌ User disconnected:', socket.id);
  });
});

// Basic routes
app.get('/', (req, res) => {
  res.json({
    message: "Docsy API Server",
    status: "Running",
    features: ["Real-time Comments", "Annotations", "Socket.IO"]
  });
});

app.get('/db-test', async (req, res) => {
  try {
    const result = await pool.query('SELECT NOW()');
    res.json({
      postgresql: result.rows[0],
      mongodb: 'Connected ✅',
      socketio: 'Ready ✅'
    });
  } catch (err) {
    console.error(err);
    res.status(500).send('DB query failed');
  }
});



const PORT = process.env.PORT || 5000;
server.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
  console.log(`🔌 Socket.IO ready for real-time features`);

});
