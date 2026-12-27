# 🚑 Ambulance Dispatch Backend

A backend system for managing ambulance services, handling emergency requests, coordinating ambulance dispatch, and supporting secure communication and payment workflows.

The project is built with **Node.js, Express.js, TypeScript, PostgreSQL, Prisma ORM, and Redis**, following a modular backend architecture.

---

## 📌 Table of Contents

1. [Project Overview](#-project-overview)
2. [Key Features](#-key-features)
3. [Technology Stack](#-technology-stack)
4. [System Architecture](#-system-architecture)
5. [Project Structure](#-project-structure)
6. [Getting Started](#-getting-started)
7. [Environment Variables](#-environment-variables)
8. [Database Setup](#-database-setup)
9. [Redis Configuration](#-redis-configuration)
10. [Authentication & Security](#-authentication--security)
11. [Email & OTP System](#-email--otp-system)
12. [Cloudinary Integration](#-cloudinary-integration)
13. [Payment Integration](#-payment-integration)
14. [Ambulance Dispatch System](#-ambulance-dispatch-system)
15. [Available Scripts](#-available-scripts)
16. [Deployment](#-deployment)
17. [Troubleshooting](#-troubleshooting)

---

## 🚀 Project Overview

Ambulance Dispatch Backend is a server-side application designed to manage emergency ambulance service operations.

The system provides backend infrastructure for handling users, authentication, emergency service requests, ambulance dispatch operations, notifications, and payment processing.

The application uses a modular architecture to separate business logic, database operations, middleware, and API routes.

### Main Objectives

- Provide a structured backend for ambulance service management.
- Handle authentication and secure user sessions.
- Support emergency request and ambulance dispatch workflows.
- Manage time-sensitive dispatch operations.
- Provide reliable database and caching infrastructure.
- Integrate third-party services for email, media storage, and payments.

---

## ✨ Key Features

### 1. Authentication & Authorization
- JWT-based authentication.
- Access token and refresh token configuration.
- Secure password hashing using bcrypt.
- OTP-based verification support.
- HTTP cookie configuration.
- Configurable token expiration.

### 2. User Management
- User-related backend operations.
- Secure authentication and session management.
- OTP and email verification infrastructure.

### 3. Ambulance Dispatch Management
- Emergency dispatch configuration.
- Dispatch timeout management.
- Redis-based infrastructure.
- Background dispatch maintenance jobs.

### 4. Email & OTP
- SMTP-based email integration.
- OTP generation and verification infrastructure.
- HMAC-based OTP security configuration.
- Configurable email sender.

### 5. Media Management
- Cloudinary integration.
- Cloud-based image and media storage.

### 6. Payment Integration
- bKash payment gateway integration.
- Payment callback configuration.
- Payment result redirection.
- Configurable payment credentials.

### 7. Database Management
- PostgreSQL relational database.
- Prisma ORM.
- Centralized database schema management.

### 8. Production Configuration
- Environment-based configuration.
- CORS management.
- Cookie security settings.
- Production deployment support.

---

## 🛠 Technology Stack

| Technology | Purpose |
|---|---|
| Node.js | JavaScript runtime |
| Express.js | Backend framework |
| TypeScript | Type safety |
| PostgreSQL | Relational database |
| Prisma ORM | Database access and schema management |
| Redis | Caching and dispatch-related infrastructure |
| JWT | Authentication |
| bcrypt | Password hashing |
| Nodemailer | Email communication |
| Cloudinary | Media storage |
| bKash | Payment gateway |
| Docker | Local infrastructure support |
| Vercel | Deployment platform |

---

## 🏗 System Architecture

The project follows a modular backend architecture.

```text
                Client Applications
                        |
                        v
                 Express Server
                        |
                        v
                 Middleware Layer
                        |
          +-------------+-------------+
          |             |             |
          v             v             v
      Auth Module   Dispatch Module  Other Modules
          |             |             |
          +-------------+-------------+
                        |
                        v
                 Business Logic
                        |
              +---------+---------+
              |                   |
              v                   v
          PostgreSQL             Redis
              |
              v
          Prisma ORM

       External Integrations
       - SMTP / Email
       - Cloudinary
       - bKash Payment Gateway
```

### Architectural Principles

- Modular separation of responsibilities.
- Reusable middleware.
- Centralized configuration.
- Type-safe development.
- Separation of application initialization and server startup.
- Maintainable and scalable code organization.

---

## 📂 Project Structure

The following represents the main project organization.

```text
ambulance-dispatch-backend/
│
├── prisma/
│   └── schema/
│
├── scripts/
│
├── src/
│   ├── app/
│   │   ├── jobs/
│   │   ├── middleware/
│   │   ├── module/
│   │   └── types/
│   │
│   ├── app.ts
│   └── server.ts
│
├── .env
├── .env.example
├── .gitignore
├── docker-compose.yml
├── package.json
├── package-lock.json
├── tsconfig.json
└── README.md
```

**Folder responsibilities:**

| Directory/File | Responsibility |
|---|---|
| `src/app/module/` | Feature-based business modules |
| `src/app/middleware/` | Application middleware |
| `src/app/jobs/` | Background and scheduled jobs |
| `src/app/types/` | Shared TypeScript types |
| `src/app.ts` | Express application configuration |
| `src/server.ts` | Server initialization and startup |
| `prisma/schema/` | Prisma database schema |
| `scripts/` | Utility and automation scripts |
| `docker-compose.yml` | Local infrastructure configuration |

---

## ⚙️ Getting Started

Follow these instructions to run the project locally.

### Prerequisites

Make sure you have installed:

- Node.js (LTS recommended)
- npm
- PostgreSQL
- Redis
- Git

### 1. Clone the Repository

```bash
git clone <https://github.com/mainulislam1492/ambulance-dispatch-backend.git>
```

### 2. Navigate to the Project

```bash
cd ambulance-dispatch-backend
```

### 3. Install Dependencies

```bash
npm install
```

### 4. Configure Environment Variables

Create a `.env` file in the root directory.

You can use the example file as a reference:

```bash
cp .env.example .env
```

On Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

Add your local database, Redis, authentication, and third-party service credentials.

### 5. Generate Prisma Client

```bash
npx prisma generate --schema prisma/schema
```

### 6. Run Database Migrations

If your project uses Prisma migrations:

```bash
npx prisma migrate dev --schema prisma/schema
```

### 7. Start Development Server

```bash
npm run dev
```

The development server runs on the configured port.

Default local port:

```text
http://localhost:5000
```

---

## 🔐 Environment Variables

The application uses environment variables to manage sensitive credentials and application configuration.

Never commit your actual `.env` file to GitHub.

Create a `.env` file using the following configuration structure.

```env
# Application
NODE_ENV=development
PORT=5000

# Database
DATABASE_URL="postgresql://username:password@localhost:5432/database_name"

# Redis
REDIS_URL="redis://localhost:6379"

# JWT Authentication
JWT_ACCESS_SECRET=
JWT_REFRESH_SECRET=
JWT_ACCESS_EXPIRES_IN=
JWT_REFRESH_EXPIRES_IN=

# OTP Security
OTP_HMAC_SECRET=

# Password Security
BCRYPT_SALT_ROUND=12

# CORS
CORS_ORIGINS=

# Cookie Configuration
COOKIE_SAMESITE=

# Email / SMTP
SMTP_HOST=
SMTP_PORT=
SMTP_USER=
SMTP_PASS=
MAIL_FROM=

# Cloudinary
CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=

# bKash Payment
BKASH_BASE_URL=
BKASH_APP_KEY=
BKASH_APP_SECRET=
BKASH_USERNAME=
BKASH_PASSWORD=
BKASH_CALLBACK_URL=

# Payment Redirect
PAYMENT_RESULT_REDIRECT_URL=

# Dispatch Configuration
DISPATCH_TIMEOUT_SECONDS=
```

### Environment Variable Description

| Variable | Description |
|---|---|
| `NODE_ENV` | Application environment |
| `PORT` | Server port |
| `DATABASE_URL` | PostgreSQL connection string |
| `REDIS_URL` | Redis connection URL |
| `JWT_ACCESS_SECRET` | Access token signing secret |
| `JWT_REFRESH_SECRET` | Refresh token signing secret |
| `JWT_ACCESS_EXPIRES_IN` | Access token expiration |
| `JWT_REFRESH_EXPIRES_IN` | Refresh token expiration |
| `OTP_HMAC_SECRET` | OTP HMAC security secret |
| `BCRYPT_SALT_ROUND` | Password hashing cost factor |
| `CORS_ORIGINS` | Allowed frontend origins |
| `COOKIE_SAMESITE` | Cookie SameSite configuration |
| `SMTP_HOST` | SMTP server hostname |
| `SMTP_PORT` | SMTP server port |
| `SMTP_USER` | SMTP authentication username |
| `SMTP_PASS` | SMTP authentication password |
| `MAIL_FROM` | Sender email address |
| `CLOUDINARY_CLOUD_NAME` | Cloudinary cloud name |
| `CLOUDINARY_API_KEY` | Cloudinary API key |
| `CLOUDINARY_API_SECRET` | Cloudinary API secret |
| `BKASH_BASE_URL` | bKash API base URL |
| `BKASH_APP_KEY` | bKash application key |
| `BKASH_APP_SECRET` | bKash application secret |
| `BKASH_USERNAME` | bKash API username |
| `BKASH_PASSWORD` | bKash API password |
| `BKASH_CALLBACK_URL` | Payment callback endpoint |
| `PAYMENT_RESULT_REDIRECT_URL` | Payment result redirect URL |
| `DISPATCH_TIMEOUT_SECONDS` | Dispatch timeout configuration |

**Security Note:** Use strong, unique secrets for production. Never expose API credentials or private keys in frontend code.

---

## 🗄 Database Setup

The project uses PostgreSQL as its primary relational database.

Prisma ORM handles database schema management and database client generation.

### Generate Prisma Client

```bash
npx prisma generate --schema prisma/schema
```

### Run Development Migrations

```bash
npx prisma migrate dev --schema prisma/schema
```

### Apply Production Migrations

```bash
npx prisma migrate deploy --schema prisma/schema
```

### Open Prisma Studio

```bash
npx prisma studio --schema prisma/schema
```

Prisma Studio provides a graphical interface for inspecting and managing database records.

---

## ⚡ Redis Configuration

Redis is used as part of the backend infrastructure, including dispatch-related operations.

Configure the Redis connection through:

```env
REDIS_URL=redis://localhost:6379
```

For production, use a managed Redis service and configure its connection URL in the deployment environment.

Redis connection availability is important for operations that depend on Redis.

---

## 🔒 Authentication & Security

The backend uses JWT-based authentication infrastructure.

### Authentication Components

- Access tokens.
- Refresh tokens.
- Password hashing with bcrypt.
- OTP security using HMAC.
- Cookie configuration.
- CORS origin restrictions.

### Security Practices

1. Store sensitive values in environment variables.
2. Never expose JWT secrets.
3. Use HTTPS in production.
4. Hash passwords before storing them.
5. Validate incoming requests.
6. Configure trusted frontend origins.
7. Protect private API operations with authentication and authorization middleware.

---

## 📧 Email & OTP System

The application uses SMTP configuration for email communication.

Nodemailer can be configured using:

```env
SMTP_HOST=
SMTP_PORT=
SMTP_USER=
SMTP_PASS=
MAIL_FROM=
OTP_HMAC_SECRET=
```

Make sure your SMTP provider allows the application to authenticate and send emails.

---

## ☁️ Cloudinary Integration

Cloudinary provides cloud-based media storage.

Configure:

```env
CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=
```

Keep the API secret private and perform authenticated upload operations from the backend.

---

## 💳 Payment Integration

The backend includes bKash payment gateway configuration.

Required environment variables:

```env
BKASH_BASE_URL=
BKASH_APP_KEY=
BKASH_APP_SECRET=
BKASH_USERNAME=
BKASH_PASSWORD=
BKASH_CALLBACK_URL=
PAYMENT_RESULT_REDIRECT_URL=
```

### Payment Configuration

- Configure the appropriate bKash API environment.
- Store credentials securely.
- Configure the payment callback URL.
- Configure the payment result redirect URL.
- Validate payment results on the backend.

**Important:** Never rely only on frontend redirection to confirm a successful payment. Verify payment status through the backend and the payment gateway.

---

## 🚑 Ambulance Dispatch System

The project contains dispatch-related background job infrastructure.

The dispatch configuration includes:

```env
DISPATCH_TIMEOUT_SECONDS=60
```

The value above is an example; configure it according to the actual application requirements.

The development server starts dispatch maintenance functionality periodically.

Redis is part of the dispatch infrastructure.

### Background Job Considerations

Background jobs that require continuous execution should run in an appropriate worker environment.

When deploying to serverless platforms such as Vercel, consider the execution lifecycle and limitations of serverless functions.

Do not assume that an in-memory timer or continuously running process will remain active between requests.

---

## 📜 Available Scripts

| Command | Description |
|---|---|
| `npm install` | Install project dependencies |
| `npm run dev` | Start development server |
| `npm run build` | Generate Prisma Client and compile TypeScript |

### Build Command

The production build executes:

```bash
prisma generate --schema prisma/schema && tsc -p tsconfig.json
```

This generates the Prisma Client and compiles the TypeScript application.

---

## 🚀 Deployment

The backend is configured for deployment using Vercel CLI.

### 1. Install Vercel CLI

```bash
npm install -g vercel
```

### 2. Login

```bash
vercel login
```

### 3. Link the Project

```bash
vercel link
```

Select the appropriate Vercel account and project.

### 4. Configure Environment Variables

Configure the required production environment variables in:

**Vercel Dashboard → Project → Settings → Environment Variables**

Required services include:

- PostgreSQL
- Redis
- JWT secrets
- SMTP
- Cloudinary
- bKash

### 5. Deploy to Production

```bash
vercel --prod
```

### 6. Verify Deployment

After successful deployment, Vercel provides a production URL.

Example:

```text
https://your-project.vercel.app
```

Test the API using your actual configured endpoints.

### Production Considerations

- Configure production database access.
- Use a managed Redis service.
- Apply database migrations safely.
- Configure CORS for the production frontend.
- Update payment callback URLs.
- Verify SMTP connectivity.
- Ensure background dispatch jobs run reliably outside the request lifecycle when necessary.

---

## 🐛 Troubleshooting

### Prisma Client Not Generated

Run:

```bash
npx prisma generate --schema prisma/schema
```

### TypeScript Cannot Find Node Types

Install Node.js type definitions:

```bash
npm install -D @types/node
```

If Vercel omits development dependencies during the build, configure its install command to include them:

```bash
npm install --include=dev
```

### Database Connection Error

Check:

- PostgreSQL server availability.
- `DATABASE_URL` correctness.
- Database credentials.
- Network access and connection pooling.

### Redis Connection Error

Check:

- Redis server availability.
- `REDIS_URL`.
- Redis authentication.
- Network connectivity.

### Email Sending Error

Verify SMTP hostname, port, username, password, and sender configuration.

### Payment Integration Error

Verify bKash credentials, API environment, callback URL, and payment verification logic.

---

## 🔑 Important Notes

- Keep `.env` out of version control.
- Maintain `.env.example` with variable names but without actual secrets.
- Do not expose backend credentials to frontend applications.
- Use separate configurations for development and production.
- Run production database migrations before relying on new schema changes.
- Test authentication, dispatch, and payment workflows after deployment.
- Ensure background jobs are hosted in an environment that supports their execution requirements.

---

## 👨‍💻 Development

Contributions, suggestions, and improvements are welcome.

When contributing:

1. Create a feature branch.
2. Follow the existing modular architecture.
3. Keep TypeScript types consistent.
4. Test changes locally.
5. Write meaningful commit messages.
6. Submit a pull request.

---

## 📄 License

Specify the project's license here before publishing or distributing the repository.

---

**Ambulance Dispatch Backend**

Built with Node.js, Express.js, TypeScript, PostgreSQL, Prisma ORM, and Redis.

