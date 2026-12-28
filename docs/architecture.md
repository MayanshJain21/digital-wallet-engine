# Architecture

## Overview

The system is a modular monolith in a monorepo: one NestJS API and one React single-page app. A single deployable backend lets a financial operation run in one database transaction without distributed coordination.

This document describes what is implemented. It grows as features are added.

## Request handling

1. The logger assigns a request ID. It reuses an incoming `X-Request-Id` made of 8 to 64 letters, digits, `-` or `_`, and otherwise generates a UUID. The ID is returned in the response header, in error bodies and in logs.
2. Helmet sets security headers, and CORS allows only the configured origins.
3. A global validation pipe checks input DTOs and rejects unknown properties.
4. A global exception filter converts every failure to one response format. Unexpected errors are logged in full, but clients receive only a generic message.

`backend/src/app.setup.ts` holds this configuration and is shared by the server and the end-to-end tests.

## Configuration

`backend/src/config/environment.ts` defines and validates all environment variables. Startup fails if a value is missing or malformed. Error messages name the variable and the rule but omit the rejected value.

## Logging

Pino writes JSON logs, or readable output in development. Authorization headers, cookies, passwords and tokens are redacted. Health checks are excluded from request logs.

## Frontend

The browser calls the API through the same origin. In development, Vite forwards `/api` to the backend. Colours are CSS variables that follow the operating system's light or dark setting.
