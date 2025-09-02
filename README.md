# 🚀 Docsy – Collaborative Media & Documents

Docsy is a full‑stack app for uploading media, annotating, commenting and collaboratively editing documents with real‑time presence. This README gets you from clone → run → contribute, and is ready for GitHub.

### Features
- Real‑time collaborative editor (Yjs + TipTap)
  - Multi-user cursors and presence
  - Online mode via y-websocket; resilient offline fallback
  - Permission-aware editing (editor/reviewer/viewer)
- Document workflow
  - Upload and edit documents (TXT, PDF, DOC/DOCX, XLS/XLSX, PPT/PPTX, CSV)
  - Server-side text extraction for DOC/DOCX (Mammoth)
  - Save content to Postgres and sync plain-text to MinIO
  - Download latest document content
- Media library
  - Upload images, videos, and documents (50 MB limit)
  - Smart type detection, title auto-fill, inline rename, delete
  - Filtering by type (image/video/document) and quick stats
- Sharing & collaboration
  - Share media directly with users
  - Organization-based sharing with roles: owner, reviewer, viewer
  - “Shared with you” view with filters (organization, permission)
  - Invitation flow: send/accept/reject org invites
- Comments & annotations
  - Threaded comments (MongoDB)
  - Image and video annotations; time-based markers for video
- Organizations
  - Auto-create personal organization on first login
  - View orgs, member directory, roles, and join dates
  - Keycloak Organizations integration (optional, graceful fallback)
- Authentication & authorization
  - Keycloak login
  - Optional role mapping to a per-user Keycloak client (owner/reviewer/viewer)
- Storage & infrastructure
  - MinIO (S3-compatible) buckets for media and documents
  - PostgreSQL for core app data; MongoDB for comments/annotations
  - Docker Compose for one-command local infra

### Tech Stack
- Client: Next.js, TipTap, y-websocket, TailwindCSS
- Server: Node.js/Express, PostgreSQL, MongoDB, Socket.IO, MinIO SDK
- Auth: Keycloak

---

## Architecture Overview

- Client (Next.js)
  - Auth via Keycloak JS adapter; tokens used for API calls
  - Collaborative editor (TipTap + Yjs) with y-websocket
  - Socket.IO client for notifications (invites, presence)
- Server (Express)
  - REST API for media, users, organizations, invites, comments, annotations
  - Socket.IO server namespace for Yjs and app events
  - Keycloak Admin API integrations (organizations, client roles)
- Data stores
  - PostgreSQL: users, media, organizations, memberships, shares, invites
  - MongoDB: comments and annotations (document/array-friendly)
  - MinIO (S3): binary media/doc files; plain-text content mirrors for docs

---

## Data Storage Model

- Media files
  - Binary payloads stored in MinIO bucket `docsy` using unique object keys
  - `media.file_path` stores a full HTTP URL to the MinIO object for direct access
  - 50 MB upload limit enforced by Multer
- Documents
  - On upload: plain-text (TXT/CSV) content extracted server-side and saved into `media.content`
  - DOC/DOCX: content extracted on demand via Mammoth and cached back into `media.content`
  - On save from editor: content stored in Postgres (`media.content`) and mirrored as plain text into the MinIO object
  - Download endpoint streams the latest clean text content
- Metadata (PostgreSQL)
  - `users`: id, keycloak_id, username, email, role
  - `media`: id, title, type (image|video|document), file_path, uploaded_by, content, timestamps
  - `media_shared`: media sharing with `shared_with`, `permission_level` (viewer|reviewer|editor)
  - `organizations`, `organization_users`, `organization_invites`
- Collaboration side data (MongoDB)
  - `comments`: mediaId, userId, username, text, timestamps
  - `annotations`: mediaId, userId, username, coordinates, optional timestamp for video

---

## Authentication & Keycloak Integration

- Login flow
  - Client uses `keycloak-js` to authenticate; tokens attached to API calls
  - On first authenticated use, server ensures a corresponding `users` row exists
- Organizations (Keycloak optional integration)
  - On registration, server attempts to create a Keycloak Organization and add the user as a member (owner)
  - If Keycloak org creation fails, the app continues with DB-only orgs (graceful fallback)
- Client roles per user (optional)
  - Server attempts to create a per-user Keycloak client `client-<username>` with roles: owner, reviewer, viewer
  - Maps the owner role to the registering user; reviewer/viewer can be assigned to invitees upon acceptance
- Invites
  - User sends org invites; pending invites surfaced in the UI (badge/button)
  - Accept: adds membership in DB, invites or directly adds user in Keycloak org, and maps a client role
  - Reject: marks invite rejected in DB

---

## Real-time Collaboration (Socket.IO + Yjs)

- Transport
  - Socket.IO provides the WebSocket transport at `ws://<server>/yjs`
  - The editor connects using `y-websocket` with room `document-<mediaId>`
- Modes
  - Online mode: Yjs is the single source of truth; TipTap binds to Yjs content
  - Offline fallback: editor uses last known HTML; on reconnect, initializes Yjs if empty and resumes sync
- Presence & cursors
  - CollaborationCursor shows active users with colors and names (from Keycloak profile)
- Persistence
  - Save action posts current HTML to the server; server cleans HTML to plain text for MinIO while keeping HTML in Postgres

---

## Prerequisites
- Node.js 18+
- Docker Desktop (with docker-compose)
- Git

> Tip: On Windows use PowerShell 7+.

---

## Repository Structure

```
docsy/
  client/                # Next.js app (UI)
  server/                # Express API + Socket.IO
  docker/                # Compose for Postgres, Mongo, Keycloak, MinIO
  Documents_For_Testing/ # Sample documents
  README.md
```

---

## 1) Start Infra with Docker

```bash
cd docker
docker-compose up -d
```

Services that will start:
- PostgreSQL (app data)
- MongoDB + Mongo Express (comments/annotations)
- Keycloak (auth)
- MinIO (S3 compatible) – bucket: `docsy`

Open consoles (optional):
- MinIO Console: http://localhost:9001 (minioadmin/minioadmin)
- Keycloak: http://localhost:8080 (admin/admin)
- Mongo Express: http://localhost:8081

> Wait 2–3 minutes for all containers to become healthy.

---

## 2) Configure Server

```bash
cd ../server
npm install
```

Create `.env` (or copy this to `server/.env`):

```
PORT=5000
NODE_ENV=development

DB_HOST=localhost
DB_PORT=5432
DB_NAME=docsydb
DB_USER=docsyuser
DB_PASSWORD=docsypass

MONGODB_URI=mongodb://admin:admin123@localhost:27017/docsy?authSource=admin

AWS_S3_ENDPOINT=http://localhost:9000
AWS_S3_REGION=us-east-1
AWS_S3_BUCKET=docsy
AWS_ACCESS_KEY_ID=minioadmin
AWS_SECRET_ACCESS_KEY=minioadmin

KEYCLOAK_SERVER_URL=http://localhost:8080
KEYCLOAK_REALM=docsy
KEYCLOAK_ADMIN_USER=admin
KEYCLOAK_ADMIN_PASSWORD=admin
```

Initialize DB schema (optional if already auto‑migrated):

```bash
node migrate-db.js
```

Run the server:

```bash
npm start
```

Server runs at `http://localhost:5000` and Socket.IO/Yjs at `ws://localhost:5000`.

> Windows note: if a port is stuck in use, find/kill the PID:
> ```powershell
> netstat -ano | findstr :5000
> taskkill /PID <PID> /F
> ```

---

## 3) Configure Client

```bash
cd ../client
npm install
```

Create `client/.env.local`:

```
NEXT_PUBLIC_API_URL=http://localhost:5000
NEXT_PUBLIC_SOCKET_URL=ws://localhost:5000
```

Run the client:

```bash
npm run dev
```

Client runs at `http://localhost:3000` (or next free port). Log in via Keycloak.

---

## 4) Keycloak Quick Setup (once)
1. Open http://localhost:8080 → Keycloak admin (admin/admin)
2. Create realm `docsy`
3. Create client `docsy-client` (public)
   - Valid redirect URIs: `http://localhost:3000/*`
   - Web origins: `http://localhost:3000`
4. Create user `testuser` with password `password123` (not temporary)

---

## 5) Usage Tips
- Upload media and documents from the dashboard
- Share media via organizations; roles map to permission levels
- Document editor works offline; content syncs when online

---

## Troubleshooting

### Port in use (3000/5000)
```powershell
netstat -ano | findstr :3000
taskkill /PID <PID> /F
```

### Docker not healthy / services missing
```bash
cd docker
docker-compose ps
docker-compose logs -f
docker-compose restart
```

### MinIO bucket mismatch
- Ensure `AWS_S3_BUCKET=docsy` in `server/.env`
- MinIO Console → check bucket `docsy` exists

### Windows: setting env for one command
```powershell
set PORT=5001 && npm start
```

### Multiple npm lockfiles warning
- Prefer the repository root `package-lock.json`. You may remove `client/package-lock.json` if warned.

---

## Developer Notes
- Collaboration uses Yjs + y-websocket. The client sets content only in offline fallback; in online mode, Yjs is the source of truth to avoid duplication.
- Server writes document content to Postgres and updates MinIO for text files.
- Keycloak integrations are best-effort; if Keycloak APIs fail locally, DB flows still work.

---

## Quick Commands

```bash
# Infra
cd docker && docker-compose up -d

# API
cd server && npm install && npm start

# Web
cd client && npm install && npm run dev

# Shutdown
cd docker && docker-compose down
```

---
