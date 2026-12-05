# HCMUE-MS — HCMUE Management System

A unified management platform for **Ho Chi Minh City University of Education (HCMUE)** covering student records, NFC/RFID card tracking, live attendance (Web, Mobile, and Windows PyQt6 Desktop), volunteer day tracking, activity & shift registration, and multi-campus room booking.

## Architecture

| Component | Stack | Path |
|---|---|---|
| **Backend API** | Node.js, Express, TypeScript, Prisma, PostgreSQL, Socket.IO | `backend/` |
| **Web Frontend** | React 19, TypeScript, Vite, Tailwind CSS v4 | `frontend/` |
| **Desktop NFC App** | Python, PyQt6, `pyscard` (PC/SC NFC), PyInstaller (Standalone NFC Attendance) | `attendance-desktop/` |
| **PC/SC NFC Bridge** | Python CLI bridge for local NFC readers | `nfc-bridge/` |
| **Mobile Companion** | Android (Kotlin) & iOS (Swift) NFC readers | `mobile/` |
| **Reverse Proxy** | Nginx (HTTPS / HTTP2 / WebSocket) | `nginx/` |

## Core Features

- **Unified Authentication & Role-Based Access Control (RBAC)**
  - Single login portal (`/login`) automatically routing administrators, delegated staff/students, and students to their respective workspaces.
  - Fine-grained permission delegation (`canManageAttendance`, `canManageVolunteer`, `canCreateActivity`, `canBookRoom`, `canManageRooms`) allowing delegated users to access only their assigned modules inside the dashboard. Student accounts are strictly restricted from campus/room management (`canManageRooms`).
  - Strict CORS allowlist, per-route rate limiting (failed login protection & public lookup throttling), bcrypt password hashing, HttpOnly cookies, and production-protected Swagger docs.
- **Student Portal (`/student`)**
  - View verified volunteer days, recognized participation records, registered activities/shifts, and NFC/RFID card link status.
  - Searchable volunteer history and modal-based password management.
- **Live Attendance & Device Management**
  - Multi-round Check-in / Check-out attendance sessions with real-time Socket.IO updates.
  - Supports PC/SC NFC cards (`APDU FF CA 00 00 00`), USB HID scanners, and manual student ID entry.
  - Automatic RFID card registration/replacement with full audit history.
- **Volunteer Activities & Excel Import/Export**
  - Public activity/shift registration, strict Check-in & Check-out attendance verification before crediting volunteer days, deterministic deduplication on Excel imports, and formatted Excel exports.
- **Multi-Campus Room Booking**
  - Dynamic campus & room catalog across all 9 HCMUE campuses/branches, capacity filtering, booking approval workflow, and printable schedules.

## Getting Started

### 1. Backend

```bash
cd backend
cp ../.env.example .env
npm install
npx prisma generate
npx prisma db push
npm run seed
npm run dev
```

### 2. Frontend

```bash
cd frontend
npm install
npm run dev
```

### 3. Desktop NFC Attendance App (Windows `.exe`)

```bash
cd attendance-desktop
pip install -r requirements.txt
python hcmue_nfc_portable.py
```

## Security Notes

- Never commit `.env`, SSL certificates (`ssl/`), database dumps (`backups/`), or student data spreadsheets (`*.xlsx`).
- Always configure strong `SESSION_SECRET` and `CORS_ORIGIN` values in production.

## License

Internal university management system for HCMUE.
