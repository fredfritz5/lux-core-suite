# System Architecture — Visual Reference

[PROJECT_DOCUMENTATION.md](../PROJECT_DOCUMENTATION.md) section 2 already
covers this system's architecture in prose depth — row-level security,
branch isolation, the reservation ledger's exclusion constraint, the
transactional-outbox event bus, the Business Unit installation model, and
the permissions model. This document does not repeat that reasoning; it is
the diagram-only companion, verified directly against the code and against
`docs/Server_Documentation.md` Appendix A (the actual production facts, not
generic infrastructure).

## 1. High-level system / component diagram

```mermaid
flowchart TB
    subgraph Clients
        GB["Guest browser<br/>(public guest site, per-tenant)"]
        SB["Staff browser<br/>(owner/GM dashboard, front desk, housekeeping)"]
    end

    CT["Cloudflare Tunnel<br/>(cloudflared.service, systemd)"]
    NGX["Nginx<br/>/etc/nginx/sites-enabled/"]

    subgraph Server["Single Proxmox LXC container — razzo-stays"]
        FE["PM2: razzo-hms-frontend<br/>TanStack Start (Nitro node-server), port 3000"]
        BE["PM2: razzo-hms-backend<br/>Node/Express API, port 4001"]
        PG[("PostgreSQL<br/>hospitality_core")]
        RD[("Redis<br/>holds, cache, event bus")]
    end

    subgraph External["External integrations"]
        MPESA["M-Pesa Daraja API<br/>(Paybill/Till)"]
        LLM["LLM provider<br/>Gemini / Groq / Anthropic<br/>(LLM_PROVIDER)"]
        MAIL["Email — Brevo SMTP<br/>(gmail/resend as fallbacks)"]
        CLOUD["Cloudinary<br/>(media storage)"]
    end

    GB -->|HTTPS| CT
    SB -->|HTTPS| CT
    CT --> NGX
    NGX -->|"stay.razzorisiti.com/*<br/>(except /api/)"| FE
    NGX -->|"stay.razzorisiti.com/api/*<br/>api.razzorisiti.com/*"| BE
    FE -->|"server-side API calls"| BE
    BE --> PG
    BE --> RD
    BE --> MPESA
    BE --> LLM
    BE --> MAIL
    BE --> CLOUD
```

**Caption:** One small server runs both application processes under PM2,
fronted by Nginx and reached only through a Cloudflare Tunnel — there is no
directly-exposed port on the box itself. Nginx is the actual router between
the website process and the API process; the tunnel is a transparent pipe
into Nginx, not a second router (`docs/Server_Documentation.md` Appendix A).
See §4 for the exact routing rule and port numbers.

## 2. Request-flow sequence: guest books a room

Representative flow chosen because it exercises the full authorization
chain and the system's core guarantee — the reservation ledger's
double-booking rejection (PROJECT_DOCUMENTATION.md §2.3) — including the
rejection path when two requests race for the same room/dates.

```mermaid
sequenceDiagram
    actor G as Guest browser
    participant FE as Frontend (TanStack Start)
    participant BE as Backend route<br/>POST /reservations
    participant MW as requireAuth /<br/>attachPropertyContext
    participant SVC as reservationService<br/>.createReservation
    participant LOCK as Redis room lock<br/>(withRoomLock)
    participant TX as withTenant()<br/>(Prisma tx)
    participant PG as PostgreSQL<br/>(RLS + exclusion constraint)

    G->>FE: Submit booking (room, dates, guest info)
    FE->>BE: POST /reservations {propertyId, roomId, guest, checkIn, checkOut}
    BE->>MW: requireAuth
    MW-->>BE: 401 if no/invalid session cookie or bearer token
    BE->>MW: attachPropertyContext
    MW-->>BE: 403 if branch-restricted user requests a different branch
    BE->>SVC: createReservation({tenantId, propertyId, roomId, ...})
    SVC->>LOCK: SET lock:room:{roomId} NX PX 5000
    alt lock already held
        LOCK-->>SVC: not acquired
        SVC-->>BE: throw RoomLockError
        BE-->>FE: 409 "currently being booked by another request"
    else lock acquired
        SVC->>TX: withTenant(tenantId, tx => ...)
        TX->>PG: SELECT set_config('app.current_tenant_id', tenantId, true)
        TX->>PG: INSERT INTO reservations (...) status='CONFIRMED'
        alt overlapping CONFIRMED/CHECKED_IN reservation exists for this room
            PG-->>TX: ERROR — no_overlapping_reservations exclusion violation
            TX-->>SVC: propagate error
            SVC-->>BE: throw RoomNotAvailableError
            BE-->>FE: 409 "Room not available"
        else no overlap
            PG-->>TX: row inserted
            TX-->>SVC: Reservation row
            SVC-->>BE: Reservation
            BE-->>FE: 201 {reservation}
        end
        SVC->>LOCK: release (Lua script, only if token still matches)
    end
    FE-->>G: Confirmation page / error message
```

**Caption:** The Redis lock is a fast-fail optimization only — the actual,
unconditional guarantee against double-booking is the Postgres exclusion
constraint (`no_overlapping_reservations`, `EXCLUDE USING gist`), which
rejects the `INSERT` at the data layer even if the Redis lock were somehow
bypassed. `attachPropertyContext` runs before the service layer and can
already reject the request (branch isolation, application-layer); the
exclusion constraint runs inside the transaction itself and can reject the
write regardless of what application code does (data-layer, unconditional).

## 3. Entity-relationship diagram (core relationships)

Not exhaustive — the real schema has 137 tables. This shows the
Organization → Branch → bookable-inventory spine, plus how a Business Unit
attaches to that spine and owns its own operational tables, using
Restaurant as the representative example (Spa follows the identical shape:
`SpaTreatment`/`SpaTherapist`/`SpaAppointment` in place of
`RestaurantTable`/`MenuItem`/`RestaurantTableReservation`).

```mermaid
erDiagram
    TENANT ||--o{ PROPERTY : "has branches"
    TENANT ||--o{ BUSINESS_UNIT_INSTALLATION : "installs units (tenant-wide when propertyId is null)"
    PROPERTY ||--o{ BUSINESS_UNIT_INSTALLATION : "installs units (property-scoped)"
    PROPERTY ||--o{ ROOM_TYPE : "defines"
    PROPERTY ||--o{ ROOM : "contains"
    ROOM_TYPE ||--o{ ROOM : "categorizes"
    PROPERTY ||--o{ RESERVATION : "hosts"
    ROOM ||--o{ RESERVATION : "booked via (no_overlapping_reservations)"
    GUEST ||--o{ RESERVATION : "makes"
    TENANT ||--o{ GUEST : "owns"

    PROPERTY ||--o{ RESTAURANT_TABLE : "has (Business Unit example)"
    RESTAURANT_TABLE ||--o{ RESTAURANT_TABLE_RESERVATION : "booked via (no_overlapping_table_reservations)"
    GUEST ||--o{ RESTAURANT_TABLE_RESERVATION : "optionally linked to"

    TENANT {
        string id PK
        string slug UK
        string domain UK
        FacilityType[] enabledFacilityTypes
    }
    PROPERTY {
        string id PK
        string tenantId FK
        string name
        PropertyStatus status
    }
    BUSINESS_UNIT_INSTALLATION {
        string id PK
        string tenantId FK
        string businessUnitId
        string propertyId FK "nullable = tenant-wide install"
        BusinessUnitInstallationStatus status
    }
    ROOM_TYPE {
        string id PK
        string propertyId FK
    }
    ROOM {
        string id PK
        string propertyId FK
        string roomTypeId FK
    }
    RESERVATION {
        string id PK
        string tenantId FK
        string propertyId FK
        string roomId FK
        string guestId FK
        date checkIn
        date checkOut
        ReservationStatus status
        ReservationSource source "DIRECT | WALK_IN | EXTERNAL_CHANNEL"
    }
    GUEST {
        string id PK
        string tenantId FK
        string name
        string email
    }
    RESTAURANT_TABLE {
        string id PK
        string propertyId FK
    }
    RESTAURANT_TABLE_RESERVATION {
        string id PK
        string tableId FK
        string guestId FK "nullable"
        datetime startsAt
        datetime endsAt
        RestaurantTableReservationStatus status
    }
```

**Caption:** `BusinessUnitInstallation.propertyId` is nullable by design —
a null row means the unit is installed tenant-wide (every branch); a row
with a concrete `propertyId` means it's installed at just that one branch,
and both can coexist for the same tenant/unit pair (PROJECT_DOCUMENTATION.md
§2.6). Every bookable resource in the platform — `Reservation` on `Room`,
`RestaurantTableReservation` on `RestaurantTable`, and (not shown) Spa's
`SpaAppointment` on `SpaTreatmentRoom`/`SpaTherapist` — reuses the identical
`EXCLUDE USING gist` pattern against its own resource + time-range columns.

## 4. Deployment topology

Facts below are pulled directly from `docs/Server_Documentation.md`
Appendix A ("Server & hosting facts", "Web server routing (Nginx)") — real
production values, not representative placeholders.

```mermaid
flowchart LR
    subgraph Internet
        U1["Guest / staff browser"]
    end

    subgraph CF["Cloudflare"]
        TUN["Tunnel — cloudflared.service<br/>cloudflared --no-autoupdate tunnel run<br/>--token-file /etc/cloudflared/&lt;token-file&gt;"]
    end

    subgraph LXC["Proxmox LXC container: razzo-stays (~1GB RAM, ~20GB disk)"]
        direction TB
        NGINX["Nginx<br/>config: /etc/nginx/sites-enabled/"]

        subgraph PM2["PM2 process manager"]
            FEP["razzo-hms-frontend<br/>port 3000<br/>Nitro node-server preset<br/>script: web/build/server/index.mjs"]
            BEP["razzo-hms-backend<br/>port 4001<br/>tsc build → dist/"]
        end

        PG[("PostgreSQL<br/>db: hospitality_core<br/>role: app_user (RLS-bound, not superuser)")]
        RD[("Redis<br/>127.0.0.1:6379")]

        APPDIR["/var/www/razzo-hms  (live)<br/>/var/www/razzo-hms-old  (fallback copy)"]
    end

    U1 --> TUN --> NGINX
    NGINX -->|"api.razzorisiti.com/*  → all traffic"| BEP
    NGINX -->|"stay.razzorisiti.com/api/*"| BEP
    NGINX -->|"stay.razzorisiti.com/*  (everything else)"| FEP
    BEP --> PG
    BEP --> RD
    FEP -.->|reads code from| APPDIR
    BEP -.->|reads code from| APPDIR
```

**Caption:** Two Nginx routing rules cover both public domains:
`api.razzorisiti.com` is sent entirely to the backend (port 4001);
`stay.razzorisiti.com` splits on path — `/api/` goes to the backend, every
other path goes to the frontend (port 3000). The frontend had briefly been
built with Nitro's `vercel` preset (a leftover from an earlier Vercel-hosting
plan) before being switched to `node-server`, the preset that actually
produces the standalone `build/server/index.mjs` script PM2 is configured to
run — see [DECISION_RECORDS.md](DECISION_RECORDS.md) ADR-007. `app_user`,
the database role the backend connects as, is deliberately not a Postgres
superuser — row-level security cannot be bypassed by the application's own
credentials (PROJECT_DOCUMENTATION.md §2.1); only a superuser session,
never used by the running application, can bypass it.
