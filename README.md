# SCIM Gateway

[![build](https://img.shields.io/github/actions/workflow/status/jelhub/scimgateway/test-release.yml?event=release&label=build&style=flat-square)](https://github.com/jelhub/scimgateway/actions/workflows/test-release.yml?query=event%3Arelease)
[![npm Version](https://img.shields.io/npm/v/scimgateway.svg?style=flat-square&label=latest)](https://www.npmjs.com/package/scimgateway)
[![npm Downloads](https://img.shields.io/npm/dm/scimgateway.svg?style=flat-square)](https://www.npmjs.com/package/scimgateway)
[![GitHub forks](https://img.shields.io/github/forks/jelhub/scimgateway.svg?style=social&label=Fork)](https://github.com/jelhub/scimgateway)

**Author:** [Jarle Elshaug](https://www.elshaug.xyz)

**Turn any destination into a SCIM-compatible provisioning interface — without vendor lock-in.**

SCIM Gateway is an identity integration gateway that translates **SCIM 1.1 and SCIM 2.0** requests into endpoint-specific protocols such as **REST, SQL, NoSQL, LDAP and SOAP**.

**Build integrations with an AI coding agent.** No connector for your system? Point an AI coding agent (GitHub Copilot, Claude Code, OpenAI Codex, ...) at your endpoint's API documentation. SCIM Gateway ships the knowledge the agent needs — a plugin API reference with handler contracts, a tested template, a smoke test and step-by-step skills — so it can build, test and debug a plugin for your own endpoint. See [Using an AI Coding Agent](#using-an-ai-coding-agent).

*AI coding agents: read [AGENTS.md](AGENTS.md) first.*

SCIM With Your Own Intelligence!

![SCIM Gateway Architecture](https://jelhub.github.io/images/ScimGateway.svg)

---

## Table of Contents

- [Features](#features)
- [Included Plugins](#included-plugins)
- [How It Works](#how-it-works)
- [Quick Start](#quick-start)
  - [Prerequisites](#prerequisites)
  - [Install SCIM Gateway](#install-scim-gateway)
  - [Verify the Default Loki Plugin](#verify-the-default-loki-plugin)
  - [Upgrading](#upgrading)
- [Running and Deployment](#running-and-deployment)
  - [Manual Startup](#manual-startup)
  - [Windows Task Scheduler](#windows-task-scheduler)
  - [Docker](#docker)
  - [Single Binary Deployment](#single-binary-deployment)
- [Configuration](#configuration)
  - [Core Options](#core-options)
  - [Authentication](#authentication)
  - [IP Allow List](#ip-allow-list)
  - [TLS & Certificates](#tls--certificates)
  - [Secrets from External Sources](#secrets-from-external-sources)
  - [Remote Log Subscription](#remote-log-subscription)
  - [Email Notifications](#email-notifications)
  - [Azure Relay](#azure-relay)
  - [Gateway Chaining](#gateway-chaining)
- [Security Checklist](#security-checklist)
- [Operations and High Availability](#operations-and-high-availability)
  - [Health Checks](#health-checks)
  - [Monitoring and Alerts](#monitoring-and-alerts)
  - [Endpoint Outages and Retries](#endpoint-outages-and-retries)
  - [Retries and Idempotency](#retries-and-idempotency)
  - [Running Several Instances](#running-several-instances)
  - [Shutdown](#shutdown)
  - [Large Directories](#large-directories)
- [Identity Provider Integration](#identity-provider-integration)
  - [Microsoft Entra ID as IdP](#microsoft-entra-id-as-idp)
  - [Symantec/Broadcom Identity Manager as IdP](#symantecbroadcom-identity-manager-as-idp)
- [Entra ID Provisioning Plugin](#entra-id-provisioning-plugin)
  - [Entra ID App Registration](#entra-id-app-registration)
  - [Least Privilege](#least-privilege)
  - [Plugin Configuration](#plugin-configuration)
  - [Using with Symantec/Broadcom (ConnectorXpress)](#using-with-symantecbroadcom-connectorxpress)
- [API Gateway](#api-gateway)
- [Building Custom Plugins](#building-custom-plugins)
  - [Using an AI Coding Agent](#using-an-ai-coding-agent)
  - [Setup](#setup)
  - [Mandatory Plugin Initialization](#mandatory-plugin-initialization)
  - [Attributes and Schema](#attributes-and-schema)
  - [Implementation Order](#implementation-order)
  - [Plugin Methods](#plugin-methods)
  - [HelperRest](#helperrest)
- [License](#license)
- [Change Log](#change-log)

---

## Features

- **SCIM 1.1 and 2.0** — users, groups, filtering, index- and cursor-based pagination ([RFC 9865](https://www.rfc-editor.org/info/rfc9865)), PATCH/PUT, Bulk Operations and ETag ([RFC 7644](https://www.rfc-editor.org/info/rfc7644))
- **Any endpoint** — included plugins for REST, SQL, NoSQL, LDAP and SOAP, or build your own; only `id` and `userName` (groups: `displayName`) are required, all other attributes are free
- **AI coding agent support** — `AGENTS.md`, agent docs, a plugin template, a SCIM smoke test and Agent Skills let an AI agent build and debug a plugin for your endpoint ([details](#using-an-ai-coding-agent))
- **Config-driven mapping** — `endpointMapper` with `valueMap` for renaming and allowlisting; the SCIM schema is generated from the mapping, including descriptions and `x-agent-schema` hints for AI/MCP clients
- **Multi-tenant** — one plugin serves several endpoints or tenants through the `baseEntity` URL segment
- **Authentication** — basic, bearer token, JWT (including Entra ID and external JWKS), OAuth client credentials and PassThrough; per-credential read-only and tenant restrictions; IP allow list
- **Entra ID plugin** — users, groups, PIM roles, access packages, licenses and MFA via Microsoft Graph, with federated credentials (no secrets)
- **`/Roles` and `/Entitlements`** endpoints, and an **API gateway** mode for non-SCIM REST APIs (`/api`, `/pub/api`)
- **Deployment** — Bun or Node.js, Docker, single binary, and Azure Relay for outbound-only connectivity
- **Operations** — real-time remote log subscription (`/logger`), email alerts (Exchange Online, Gmail, SMTP), gateway chaining, secrets from environment variables or files
- [SCIM Stream](https://elshaug.xyz/docs/scim-stream) — subscribe-based outbound provisioning as an alternative to traditional top-down IGA provisioning

Version history: [CHANGELOG.md](CHANGELOG.md).

---

## Included Plugins

| Plugin | Endpoint Type | Description |
|---|---|---|
| **loki** | NoSQL | Standalone SCIM endpoint using [LokiJS](https://github.com/techfort/LokiJS). Includes test users and groups by default. Ideal for SCIM testing. |
| **mongodb** | NoSQL | Like Loki but backed by an external MongoDB. Demonstrates multi-tenant via `baseEntity`. |
| **entra-id** | REST | Users/Groups/Roles/AccessPackages/Licenses provisioning to Microsoft Entra ID via Microsoft Graph API. |
| **generic** | REST | Generic template using `endpointMapper` and the `valueMap` option for allowlisting and name mapping e.g., groups. Defaults to plugin-loki as the SCIM target. Can also act as a SCIM version gateway (e.g. 1.1 → 2.0). |
| **api** | REST | Non-SCIM plugin demonstrating API Gateway mode for custom REST specifications. |
| **soap** | SOAP | User provisioning to a SOAP-based endpoint with example WSDLs. |
| **mssql** | SQL | User provisioning to Microsoft SQL Server. |
| **saphana** | SQL | SAP HANA–specific user provisioning. |
| **ldap** | Directory | Full LDAP plugin pre-configured for Microsoft Active Directory. |

---

## How It Works

```
Identity provider (Entra ID, Okta, IGA, ...)
      |  SCIM 1.1 / 2.0 over HTTP(S)
      v
SCIM Gateway   authentication, SCIM parsing, filtering, paging, PATCH/PUT conversion,
      |        group membership handling, schemas, responses
      v
Plugin         your endpoint logic: getUsers, createUser, modifyUser, deleteUser, getGroups, ...
      |
      v
Endpoint       REST API, database, directory, SOAP service, ...
```

The gateway does all SCIM work. A **plugin** only translates between SCIM objects and the endpoint, by implementing a few handler methods.

**Plugins and configuration.** Each plugin is a TypeScript file plus a JSON configuration file with the same name prefix, and listens on its own port:

```
lib/plugin-entra-id.ts
config/plugin-entra-id.json
```

The JSON file has two top-level objects: `scimgateway` (gateway settings: port, authentication, logging, TLS) and `endpoint` (plugin settings: connection, credentials, attribute mapping).

`index.ts` defines which plugins to start:

```ts
// start one or more plugins:
import './lib/plugin-entra-id.ts'
export {}
```

**Multiple endpoints or tenants (`baseEntity`).** An optional first URL segment selects a configuration under `endpoint.entity`:

```
http://localhost:8880/Users            -> endpoint.entity.undefined
http://localhost:8880/client-a/Users   -> endpoint.entity.client-a
```

**Attributes.** The gateway does not enforce the SCIM core schema. Only `id` and `userName` (users) and `id` and `displayName` (groups) are required; all other attributes can be standard SCIM attributes or the endpoint's own. See [Attributes and Schema](#attributes-and-schema).

---

## Quick Start

### Prerequisites

[Bun](https://bun.sh/) (recommended) or Node.js 22.6 or later.

On Windows, Bun installs to `HOMEPATH\.bun` by default. To install elsewhere, set the system environment variable `BUN_INSTALL=<path>` before running the installer, and consider adding Bun to the system path for all users.

### Install SCIM Gateway

```sh
mkdir my-scimgateway        # Windows example: mkdir c:\my-scimgateway
cd my-scimgateway
bun init -y
bun install scimgateway
bun pm trust scimgateway    # allows postinstall to copy the example files
```

This copies `index.ts`, `lib/` and `config/` (with the example plugins), the AI agent docs and skills into the package directory.

### Verify the Default Loki Plugin

`plugin-loki` is an in-memory SCIM endpoint with two test users and two test groups. Start it from the package directory:

```sh
bun .
```

> Using **Node.js**: `node --import=tsx ./index.ts`

Then, in another terminal (credentials `gwadmin` / `password`):

```sh
curl http://localhost:8880/ping
curl -u gwadmin:password http://localhost:8880/Users
curl -u gwadmin:password http://localhost:8880/Groups
curl -u gwadmin:password http://localhost:8880/Users/id-of-john.smith
curl -u gwadmin:password -G http://localhost:8880/Users --data-urlencode 'filter=userName eq "john.smith"'
curl -u gwadmin:password -G http://localhost:8880/Users --data-urlencode 'filter=emails.value co "@example.com"' --data-urlencode 'attributes=userName,emails'
curl -u gwadmin:password -G http://localhost:8880/Groups --data-urlencode 'filter=members.value eq "id-of-john.smith"' --data-urlencode 'attributes=id,displayName'
```

The same URLs can be opened in a browser, which will prompt for credentials, for example:

```sh
http://localhost:8880/Users/id-of-john.smith
http://localhost:8880/Users?filter=userName eq "john.smith"
http://localhost:8880/Groups?filter=members.value eq "id-of-john.smith"&attributes=id,displayName
```

Open `http://localhost:8880/logger` in a browser to watch the log in real time.

Press `Ctrl+C` to stop.

### Upgrading

The recommended approach is to rename the old package folder, do a fresh install, then copy your customized `index.ts`, `config/` and your own plugins in `lib/` from the previous install (not the example plugins, which the new version replaces).

```sh
# Minor upgrade
bun install scimgateway

# Major upgrade (may break existing plugins — review change log first)
bun install scimgateway@latest
```

**Excluding example plugins in production:** Bun skips `postinstall` unless you run `bun pm trust scimgateway`. For npm or Node.js environments, set `scimgateway_postinstall_skip = true` in `.npmrc` or the environment variable `SCIMGATEWAY_POSTINSTALL_SKIP=true`.

---

## Running and Deployment

### Manual Startup

```sh
bun .                         # from the package directory
bun /path/to/my-scimgateway   # or point to the package directory (Windows: bun c:\my-scimgateway)
```

Press `Ctrl+C` to stop.

### Windows Task Scheduler

Open Task Scheduler (`taskschd.msc`), right-click "Task Scheduler Library" → "Create Task":

| Tab | Setting |
|---|---|
| General | Name: `SCIM Gateway`; User: `SYSTEM`; Run with highest privileges |
| Triggers | Begin the task: At startup |
| Actions | Start a program: `<bun-install-path>\bun.exe`; Arguments: `c:\my-scimgateway` |
| Settings | Stop the task if it runs longer than: **Disabled** |

**Verify:**
1. Right-click → Run → confirm process appears in Task Manager
2. Right-click → End → confirm process disappears
3. Reboot → confirm auto-start

### Docker

#### Single Image

```sh
mkdir /opt/my-scimgateway
cd /opt/my-scimgateway
bun init -y
bun install scimgateway
bun pm trust scimgateway
cp ./config/docker/* .
cp ./config/docker/.dockerignore .

# Build
docker build --platform linux/amd64 --force-rm=true -t my-scimgateway:1.0.0 .

# Create and run
docker create --init --ulimit memlock=-1:-1 --name my-scimgateway -p 8880:8880 my-scimgateway:1.0.0
docker start my-scimgateway
docker stop my-scimgateway
```

Consider passing `-e SEED=<random>` at create time if using encrypted configuration files.

#### Docker Compose

Pre-requisites: `docker-compose` and `docker-ce`

```sh
mkdir /opt/my-scimgateway && cd /opt/my-scimgateway
bun init -y && bun install scimgateway && bun pm trust scimgateway
cp ./config/docker/* .

adduser scimgateway
mkdir /home/scimgateway/config

# Copy your plugin config to the persistent volume
scp config/plugin-loki.json scimgateway@host:/home/scimgateway/config/

docker-compose up --build -d
```

Provided compose files:

| File | Purpose |
|---|---|
| `docker-compose.yml` | Main compose file — set exposed ports and environment here |
| `Dockerfile` | Main image definition |
| `DataDockerfile` | Volume mapping |
| `docker-compose-debug.yml` | Attach VS Code debugger |
| `docker-compose-mssql.yml` | Compose example including an MSSQL container |

**Common Docker commands:**

```sh
docker ps                                      # list running containers
docker images                                  # list images
docker logs scimgateway                        # view logs
docker exec scimgateway <command>              # run command in container
docker-compose stop / start                    # stop / restart
docker-compose -f docker-compose.yml \
  -f docker-compose-debug.yml up -d           # debug mode (VS Code)
```

**Upgrade** (after upgrading the package with `bun install scimgateway`):

```sh
docker-compose down               # stops and removes this project's containers only
docker-compose up --build -d      # rebuilds the image with the new version
docker image prune -f             # optional: removes dangling (untagged) images
```

### Single Binary Deployment

Compile a plugin to a self-contained native binary (no Bun/Node runtime required):

```sh
cd my-scimgateway

bun build --compile ./lib/plugin-loki.ts \
  --target=bun-darwin-arm64 \
  --outfile ./build/plugin-loki

# For target options, see: https://bun.sh/docs/compiler/executables#supported-targets

cp -r ./config ./build

cd build
./plugin-loki   # binary name must match the config file prefix
```

The `config/` directory must be in the same folder as the binary.

---

## Configuration

The settings below go in the `scimgateway` object of the plugin's configuration file. Plugin-specific settings go in `endpoint`.

### Core Options

| Option | Type | Default | Description |
|---|---|---|---|
| `port` | number | — | Port the gateway listens on |
| `localhostonly` | boolean | false | Accept requests only from `127.0.0.1` |
| `chainingBaseUrl` | string | — | Route requests to another gateway (`http(s)://host:port`) |
| `idleTimeout` | number | 120 | Seconds before an idle connection is dropped |
| `scim.version` | string | `"2.0"` | SCIM protocol version: `"1.1"` or `"2.0"` |
| `scim.skipTypeConvert` | boolean | false | Pass multivalue attributes as-is instead of type-converted objects |
| `scim.skipMetaLocation` | boolean | false | Omit `meta.location` from responses (useful behind a reverse proxy) |
| `scim.groupMemberOfUser` | boolean | false | Keep `groups` on the user object instead of managing group membership via `modifyGroup` |
| `scim.usePutSoftSync` | boolean | false | `PUT` replaces only the attributes in the body; existing attributes are preserved |

**Logging options (`log.*`):**

| Option | Values | Default | Description |
|---|---|---|---|
| `log.loglevel.file` | off, debug, info, warn, error | off | Log level for the plugin log file |
| `log.loglevel.console` | off, debug, info, warn, error | off | Log level for stdout/stderr |
| `log.loglevel.push` | debug, info, warn, error | info | Log level for the remote real-time subscriber |
| `log.logDirectory` | path | `<package>/logs` | Override the default log directory |
| `log.customMasking` | string[] | `[]` | Additional attribute names to mask in logs, e.g. `["SSN", "weight"]` |
| `log.colorize` | boolean | true | Colorized console output; set false for plain JSON |
| `log.maxSize` | number | 20 | Max log file size in MB |
| `log.maxFiles` | number | 5 | Number of rotated log files to keep |

**`scim.skipTypeConvert` example:**

With `skipTypeConvert: false` (default), emails are converted to type-keyed objects:

```json
"emails": {
  "work": { "value": "john.smith@example.com", "type": "work" },
  "home": { "value": "", "type": "home", "operation": "delete" }
}
```

With `skipTypeConvert: true`, the array is passed as-is:

```json
"emails": [
  { "value": "john.smith@example.com", "type": "work" },
  { "value": "john.smith.org", "type": "home", "operation": "delete" }
]
```

---

### Authentication

The `auth` object supports multiple concurrent methods. Set any admin user to `null` to disable that method. Each entry supports:

- `readOnly` — if `true`, only `GET` requests are allowed
- `baseEntities` — restrict this credential to specific baseEntity values (empty array = all)

#### Basic Authentication

```json
"auth": {
  "basic": [
    {
      "username": "gwadmin",
      "password": "password",
      "readOnly": false,
      "baseEntities": []
    }
  ]
}
```

Cleartext passwords are encrypted on first gateway start.

#### Bearer Token (Shared Secret)

```json
"bearerToken": [
  {
    "token": "my-shared-secret",
    "readOnly": false,
    "baseEntities": []
  }
]
```

Supported by Entra ID provisioning. The token is encrypted on first start.

#### JWT (Standard)

```json
"bearerJwt": [
  {
    "secret": null,
    "publicKey": "jwt-public-key.pem",
    "wellKnownUri": null,
    "azureTenantId": null,
    "options": {
      "issuer": "https://my-idp.example.com"
    },
    "readOnly": false,
    "baseEntities": []
  }
]
```

- `secret` — HMAC shared secret (encrypted on start)
- `publicKey` — filename of a PEM file in `config/certs/`
- `wellKnownUri` — JWKS discovery URL, e.g. `https://keycloak.example.com/realms/my-realm/.well-known/openid-configuration`
- `azureTenantId` — Entra ID tenant ID; enables Entra-initiated provisioning using JWT validation

For Entra ID apps accessing the gateway:

```json
"wellKnownUri": "https://login.microsoftonline.com/{tenant-id}/v2.0/.well-known/openid-configuration",
"options": { "audience": "application-id" }
```

#### OAuth Client Credentials

```json
"bearerOAuth": [
  {
    "clientId": "my-client-id",
    "clientSecret": "my-client-secret",
    "readOnly": false,
    "baseEntities": []
  }
]
```

Clients request a token from `POST /oauth/token` (e.g. `http://localhost:8880/oauth/token`).

#### Authentication PassThrough

```json
"passThrough": {
  "enabled": true,
  "readOnly": false,
  "baseEntities": []
}
```

The gateway forwards the raw `Authorization` header to the plugin. The plugin must set `scimgateway.authPassThroughAllowed = true` and implement its own auth handling against the endpoint.

---

### IP Allow List

Restrict incoming traffic to specific subnets (CIDR notation). Useful for Entra ID provisioning where you want to accept traffic only from Azure IP ranges:

```json
"ipAllowList": [
  "13.64.151.161/32",
  "13.66.141.64/27",
  "2603:1056:2000::/48"
]
```

> Azure IP ranges can be downloaded from [azureipranges.azurewebsites.net](https://azureipranges.azurewebsites.net) — search for `AzureActiveDirectory` and copy the `addressPrefixes` array.

When running behind a load balancer or reverse proxy, the proxy must include the client IP in the `X-Forwarded-For` header.

---

### TLS & Certificates

#### Using PEM files

```json
"certificate": {
  "key": "key.pem",
  "cert": "cert.pem",
  "ca": "ca.pem"
}
```

Files must be in `config/certs/` or use absolute paths. For multiple CAs: `"ca": ["ca1.pem", "ca2.pem"]`.

**Generate a self-signed certificate:**

```sh
openssl req -nodes -newkey ec -pkeyopt ec_paramgen_curve:P-384 -x509 -sha384 -days 3650 \
  -keyout key.pem -out cert.pem \
  -subj "/O=My Company/OU=Application/CN=SCIM Gateway" \
  -addext "subjectAltName=DNS:localhost,IP:127.0.0.1,DNS:*.mycompany.com" \
  -addext "extendedKeyUsage=serverAuth" \
  -addext "keyUsage=digitalSignature"
```

#### Using PFX / PKCS#12

```json
"pfx": {
  "bundle": "certbundle.pfx",
  "password": "password"
}
```

> If communicating over localhost only (e.g. gateway installed directly on the provisioning server), you can skip TLS and use `http://localhost:<port>` with `"localhostonly": true`.

#### No TLS

```json
"certificate": {
  "key": null,
  "cert": null,
  "ca": null
}
```

---

### Secrets from External Sources

All configuration values can be sourced from environment variables, external JSON files, or plain text files. This supports secret managers and Kubernetes secrets.

**From environment variables:**

```json
"port": "process.env.PORT",
"log": { "loglevel": { "file": "process.env.LOG_LEVEL_FILE" } }
```

**From a shared JSON file** (dot-notation keyed by plugin name):

```json
"username": "process.file./var/run/vault/secrets.json"
```

Where `secrets.json` contains:

```json
{
  "plugin-soap.scimgateway.auth.basic[0].username": "gwadmin",
  "plugin-soap.scimgateway.auth.basic[0].password": "password",
  "plugin-soap.endpoint.username": "superuser",
  "plugin-soap.endpoint.password": "secret"
}
```

**From a single-value text file:**

```json
"secret": "process.text./var/run/vault/jwt.secret"
```

Where the file contains the raw value: `thisIsSecret`

> Set the environment variable `SEED` to a random string to override default password seeding. This also lets you copy an encrypted configuration file between machines.

---

### Remote Log Subscription

Stream real-time logs from the gateway to a browser, curl, or custom client.

**Browser:** `https://<host>/logger`

**curl:**

```sh
curl -Ns http://localhost:8880/logger -u gwadmin:password | awk '
/^data: / {sub(/^data: /,""); printf "%s", $0; last=1; next}
/^$/ {if (last) print ""; last=0}
'
```

**Custom client (TypeScript/Bun):**

```ts
const username = "gwadmin"
const password = "password"
const url = "http://localhost:8880/logger"

const headers = new Headers({
  Authorization: "Basic " + btoa(`${username}:${password}`),
  Accept: "text/event-stream"
})

// message handling and custom logic
const messageHandler = async (message: string) => {
  console.log(message)
}

async function startup() {
  while (true) {
    try {
      const resp = await fetch(url, { headers })
      if (!resp.ok || !resp.body) {
        console.error(`❌ Response error: ${resp.status} ${resp.statusText}`)
        await Bun.sleep(10_000)
        continue
      }
      console.log('✅ Connected — awaiting log events...\n')
      const reader = resp.body.pipeThrough(new TextDecoderStream()).getReader()
      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        if (!value.startsWith('data: ')) continue
        const i = value.indexOf("\n\n")
        if (i < 1) continue
        messageHandler(value.slice(6, i))
      }
      console.error("⚠️ Connection closed")
      await Bun.sleep(10_000)
    } catch (err: any) {
      console.error("❌ Connection error:", err?.message || err)
      await Bun.sleep(10_000)
    }
  }
}

startup()
```

Set a dedicated read-only credential for log collection:

```json
"auth": {
  "basic": [
    { "username": "gwadmin", "password": "password", "readOnly": false },
    { "username": "gwread",  "password": "password", "readOnly": true  }
  ],
  "bearerToken": [
    { "token": "log-secret", "readOnly": true }
  ]
}
```

Set push log level (default `info`):

```json
"log": { "loglevel": { "push": "debug" } }
```

You can also scope log output to a specific `baseEntity`: `https://<host>/<baseEntity>/logger`

---

### Email Notifications

The `email` section supports alerting on errors and sending mail from plugin code via `scimgateway.sendMail()`.

#### Microsoft Exchange Online (OAuth)

```json
"email": {
  "auth": {
    "type": "oauth",
    "options": {
      "azureTenantId": "<tenant-id>",
      "clientId": "<client-id>",
      "clientSecret": "<client-secret>"
    }
  },
  "emailOnError": {
    "enabled": true,
    "from": "noreply@example.com",
    "to": "ops-team@example.com",
    "cc": null,
    "subject": "SCIM Gateway error",
    "sendInterval": 15
  }
}
```

**Entra ID requirements:**
1. Grant the application permission `Mail.Send`
2. Restrict which mailboxes the app can send from via an Exchange `ApplicationAccessPolicy`:

```powershell
Install-Module -Name ExchangeOnlineManagement
Connect-ExchangeOnline

New-ApplicationAccessPolicy `
  -AppId <AppClientID> `
  -PolicyScopeGroupId <MailEnabledSecurityGroupId> `
  -AccessRight RestrictAccess `
  -Description "Restrict app to specific mailboxes"
```

#### Google Workspace Gmail (OAuth)

```json
"email": {
  "auth": {
    "type": "oauth",
    "options": {
      "serviceAccountKeyFile": "google-service-account.json"
    }
  },
  "emailOnError": {
    "enabled": true,
    "from": "sender@example.com",
    "to": "ops@example.com"
  }
}
```

**Google setup:**
1. [Google Cloud Console](https://console.cloud.google.com): create a Service Account → download the JSON key
2. [Google Admin](https://admin.google.com): Security → API controls → Domain Wide Delegation → add Client ID with scope `https://www.googleapis.com/auth/gmail.send`
3. Ensure `from` address has a Google Workspace license

#### SMTP Auth

```json
"email": {
  "auth": {
    "type": "smtp",
    "options": {
      "host": "smtp.gmail.com",
      "port": 587,
      "username": "user@gmail.com",
      "password": "app-password"
    }
  },
  "emailOnError": {
    "enabled": true,
    "to": "ops@example.com"
  }
}
```

---

### Azure Relay

Azure Relay lets the gateway listen for inbound SCIM requests over an outbound HTTPS/443 connection — no inbound firewall rules required.

**Cost:** ~$10/month per Hybrid Connection listener.

**Azure setup:**
1. Create a Relay namespace in Azure → create a Hybrid Connection entity (one per plugin)
2. Leave **Requires Client Authorization** unchecked unless your IdP includes a SAS token
3. Copy the primary key from Shared Access Policies → RootManageSharedaccessKey

**Plugin configuration:**

```json
"azureRelay": {
  "enabled": true,
  "connectionUrl": "https://<namespace>.servicebus.windows.net/<hybrid-connection>",
  "apiKey": "<primary-key>",
  "keyRule": "RootManageSharedaccessKey"
}
```

The `connectionUrl` becomes the SCIM base URL. Examples:

```
GET https://<namespace>.servicebus.windows.net/<hybrid-connection>/Users
GET https://<namespace>.servicebus.windows.net/<hybrid-connection>/<baseEntity>/Users
```

Multiple gateway instances sharing the same `connectionUrl` will round-robin load-balance.

> Azure Relay does not support remote log subscription.

---

### Gateway Chaining

Chain multiple gateways: `gateway1 → gateway2 → gateway3 → endpoint`. Each gateway validates authorization and forwards the request unless PassThrough is enabled.

**gateway1 configuration:**

```json
{
  "scimgateway": {
    "chainingBaseUrl": "https://gateway2:8880",
    "auth": {
      "passThrough": {
        "enabled": false
      }
    }
  }
}
```

In chaining mode the plugin binary is only used for initialization. You can simplify the plugin to the mandatory section only:

```ts
// start - mandatory plugin initialization
import { ScimGateway } from 'scimgateway'
const scimgateway = new ScimGateway()
const config = scimgateway.getConfig()
scimgateway.authPassThroughAllowed = true // and configuration file having: scimgateway.auth.passThrough=true
scimgateway.pluginAndOrFilterEnabled = false
// end - mandatory plugin initialization
```

---

## Security Checklist

Before exposing a gateway outside your own machine:

- **Change the default credentials.** The example configurations use `gwadmin` / `password`. Prefer bearer token or JWT for identity providers, and remove methods you do not use.
- **Use TLS** ([TLS & Certificates](#tls--certificates)), or `localhostonly: true` when the client runs on the same host.
- **Restrict callers** with `ipAllowList`, `readOnly` credentials where only reading is needed (e.g. log collection), and `baseEntities` per credential.
- **Keep secrets out of files you share.** Cleartext secrets are encrypted on first start; prefer `process.env.*` references ([Secrets from External Sources](#secrets-from-external-sources)) and set `SEED` when encrypted files move between machines or containers.
- **Know the unauthenticated paths.** `/ping` and the OAuth discovery documents need no credentials, and neither does `/pub/api` (`publicApi`): a plugin that implements it must do its own access control.
- **The log stream contains provisioning data.** `/logger` requires authentication; give log readers a `readOnly` credential.
- **Grant the endpoint account least privilege.** The gateway can do whatever its endpoint credentials allow. For the Entra ID plugin, see [Least Privilege](#least-privilege) (Read vs ReadWrite Graph permissions, separating provisioning from admin operations).

---

## Operations and High Availability

What to expect from a running gateway, and how to operate it in production.

### Health Checks

- **Liveness:** `GET /ping` returns `200 hello` without authentication. It shows the process is up; it does not contact the endpoint.
- **End to end:** an authenticated `GET /Users?count=1&attributes=id` runs the plugin and makes one endpoint call. Use a `readOnly` credential for it.

The shipped Docker files restart the container on failure (`restart: on-failure:3`) but define no health check. The image (`oven/bun:slim`) has no `curl`, so use Bun, e.g. in `docker-compose.yml`:

```yaml
healthcheck:
  test: ["CMD", "bun", "-e", "fetch('http://localhost:8880/ping').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]
  interval: 30s
  timeout: 5s
  retries: 3
```

### Monitoring and Alerts

- **Request log:** every request is logged as one JSON line (`logs/<plugin>.log`, or stdout with `log.colorize: false`) with `status`, `durationMs`, `method`, `url`, `clientIp`, `baseEntity` and the request/response bodies. Errors are logged at `error` level, 404 at `warn`. Feed the file to your log platform and alert on `level: error` and on `durationMs`.
- **Personal data in logs:** at `info` level, request and response bodies are logged; passwords and tokens are masked, other attributes are not (add names with `log.customMasking`). Use level `warn` or `error` if normal provisioning traffic must not be stored.
- **Rotation:** `log.maxSize` (MB) and `log.maxFiles`.
- **Live view:** `/logger` streams the log to a browser or client ([Remote Log Subscription](#remote-log-subscription)).
- **Email alerts:** `email.emailOnError` sends a mail on errors, at most one per `sendInterval` minutes (default 15) ([Email Notifications](#email-notifications)).

### Endpoint Outages and Retries

- The gateway does not queue requests. If the endpoint cannot be reached, the request fails and the error is returned to the identity provider, which retries according to its own policy (Entra ID retries and may put the application in quarantine after repeated failures).
- Plugins using `HelperRest` retry automatically: connection refused, DNS failure and timeouts fail over to the next URL in `connection.baseUrls`; HTTP 504 and expired OAuth tokens are retried; HTTP 429 waits for `Retry-After` before retrying.
- Endpoint requests are aborted after `idleTimeout` - 1 seconds (default 119), so a slow endpoint produces an error before the client connection times out.

### Retries and Idempotency

Identity providers resend requests after timeouts and errors. The gateway makes the common cases safe to repeat:

- Adding a user to a group it is already a member of, or removing a non-member, is not an error.
- Creating a user or group that already exists returns `409` when the plugin maps the endpoint's duplicate error (as `plugin-loki` and `plugin-generic` do), so the identity provider can match the existing object instead of creating a second one.
- Deleting a user first removes it from its groups; removal failures do not stop the delete.

### Running Several Instances

A gateway instance keeps no provisioning data of its own; the endpoint is the source of truth. Several instances can run behind a load balancer, or share one Azure Relay connection (round-robin), with the same configuration. Keep in mind:

- **Encrypted configuration:** secrets are encrypted with a key that includes the machine id. Set the same `SEED` environment variable on all instances, or use `process.env.*` references.
- **Gateway-issued OAuth tokens** (`bearerOAuth`, `POST /oauth/token`) are kept in the memory of the instance that issued them. Prefer `bearerToken` or `bearerJwt` (stateless), or use sticky sessions.
- **Paging through Microsoft Graph** (`plugin-entra-id`) caches next-page links in the instance's memory for 5 minutes. Sticky sessions keep a paged read on one instance.
- **Brute-force protection** counts failed logins per client IP per instance.
- `plugin-loki` in memory mode is for testing only; each instance has its own data.

### Shutdown

On `SIGTERM` / `SIGINT` the gateway stops accepting requests, gives in-flight requests a short grace period (about half a second, at most two seconds) and exits. A request still running is cut off and retried by the identity provider. `index.ts` runs under `dumb-init` in the Docker image, so signals reach the process.

### Large Directories

- The gateway asks for a user's groups with `getGroups` (`members.value eq <id>`), 200 groups per page, for every user returned without a `groups` attribute, up to 5 users in parallel. For large directories, return `groups` on users from the plugin when the endpoint can provide them, or `groups: []` if groups are not used.
- Filters combining conditions with `and` / `or` are split into simple queries, 5 in parallel.
- Use paging (`startIndex`/`count`, or cursors) for full exports; the default page size is 200.

---

## Identity Provider Integration

### Microsoft Entra ID as IdP

Entra ID can automatically provision users to SCIM Gateway, which then forwards to your endpoint plugin.

**Plugin configuration requirements:**

```json
"scimgateway": {
  "scim": { "version": "2.0" },
  "auth": {
    "bearerToken": [
      { "token": "shared-secret" }
    ],
    "bearerJwt": [
      { "azureTenantId": "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" }
    ]
  }
}
```

- `token` must match the "Secret Token" in the Entra ID provisioning configuration
- `azureTenantId` must match the Entra tenant ID
- If "Secret Token" is left blank in Entra ID, JWT (`azureTenantId`) is used automatically

**Azure Portal paths:**

```
Secret Token:  Microsoft Entra ID → Enterprise Apps → <App> → Provisioning → Secret Token
Tenant ID:     Microsoft Entra ID → Overview → Tenant ID
Attribute maps: Enterprise Apps → <App> → Provisioning → Edit attribute mappings → Mappings
```

**Required attribute mappings:**

| Object | Source | Target | Matching |
|---|---|---|---|
| User | `userPrincipalName` | `userName` | Precedence #1 |
| Group | `displayName` | `displayName` | Precedence #1 |
| Group | `members` | `members` | — |

**Entra ID behavior notes:**
- Deleting a user sends `PATCH { "active": "False" }` rather than a `DELETE` request
- Entra ID periodically checks for non-existent users/groups as a keep-alive
- Entra ID checks existence before creating (no full user explore like some other IdPs)

---

### Symantec/Broadcom Identity Manager as IdP

Use **SCIM version `"1.1"`** for Symantec/Broadcom Provisioning.

In Provisioning Manager use endpoint type `SCIM (DYN Endpoint)` or create a custom type.

**Example endpoint configuration (plugin-loki):**

```
Endpoint Name:              Loki-8880
User Name:                  gwadmin
Password:                   password
SCIM Authentication Method: HTTP Basic Authentication
SCIM Based URL:             http://localhost:8880
                        or: http://localhost:8880/<baseEntity>
```

The `baseEntity` parameter enables multi-tenant setups — create multiple endpoints with the same base URL but different `baseEntity` values (e.g. `/client-a`, `/client-b`). Define per-entity connection attributes in the plugin JSON configuration.

---

## Entra ID Provisioning Plugin

`plugin-entra-id` provisions users and groups to Microsoft Entra ID via the Microsoft Graph API.

### Entra ID App Registration

1. **Microsoft Entra ID → App registrations → New registration**
   - Name: `SCIM Gateway Inbound`
   - Accounts: This organizational directory only
2. **Overview** — copy Application (client) ID and Directory (tenant) ID
3. **Certificates & secrets → New client secret** — copy the value
4. **API permissions → Add → Microsoft Graph → Application permissions:**
   - `Directory.ReadWrite.All`
   - `Organization.ReadWrite.All`
   - Additional for signInActivity, MFA, roles, and access packages:
     - `AuditLog.Read.All` *(sign-in activity; only if using `map.user.signInActivity`; requires Entra ID Premium)*
     - `UserAuthenticationMethod.ReadWrite.All` *(MFA information and reset; only if using `map.user.mfa`)*
     - `RoleEligibilitySchedule.ReadWrite.Directory` *(PIM Eligible roles; only if using `map.user.roles`)*
     - `RoleManagement.ReadWrite.Directory` *(PIM Permanent roles; only if using `map.user.roles`)*
     - `EntitlementManagement.ReadWrite.All` *(IGA Access Packages; only if using `map.user.entitlements`)*
   - Click **Grant admin consent**
5. **Entra ID → Roles and administrators → User administrator → Add assignments** — add `SCIM Gateway Inbound`

> For full access to admin users, assign the `Global Administrator` role. The `User Administrator` role has limitations on users with admin roles.

> Note, if MFA, PIM, and Access Package `management` is not required, `ReadWrite` can be replaced with `Read`. **Remove any mapping configuration whose conditions are not met** — The minimum `Read` permissions are validated at startup.

### Least Privilege

The plugin can do exactly what its Graph permissions allow, so scope the permissions to what you need. Access is enforced by Entra ID, not by the plugin.

**Grant `Read` where no management is needed.** At startup the plugin checks read access for each mapped feature and deactivates a feature it cannot read (logged as a warning). With a `Read` permission the feature is readable, and every change is refused by Microsoft Graph (HTTP 403, returned to the client).

| Feature | Mapping | Read only | Manage |
|---|---|---|---|
| Sign-in activity | `map.user.signInActivity` | `AuditLog.Read.All` (Entra ID Premium) | — (read-only attribute) |
| MFA status / MFA reset | `map.user.mfa` | `UserAuthenticationMethod.Read.All` | `UserAuthenticationMethod.ReadWrite.All` ¹ |
| PIM eligible roles | `map.user.roles` | `RoleEligibilitySchedule.Read.Directory` (P2 or Governance) | `RoleEligibilitySchedule.ReadWrite.Directory` |
| Permanent roles | `map.user.roles` | `RoleManagement.Read.Directory` | `RoleManagement.ReadWrite.Directory` |
| Access packages | `map.user.entitlements` | `EntitlementManagement.Read.All` | `EntitlementManagement.ReadWrite.All` |

¹ MFA reset also requires read access to PIM eligible roles, because the plugin must verify the user holds no high-privilege role.

**Built-in safeguards.** Regardless of permissions, the plugin refuses to reset MFA for users holding a high-privilege role (Global Administrator, Privileged Role Administrator, Privileged Authentication Administrator, Authentication Administrator), and refuses to remove those roles.

**Separate duties with two app registrations.** A gateway credential is either read-write or `readOnly`; it cannot be limited to some operations. To let the provisioning IdP manage users and groups while only an admin process can change roles or reset MFA, use two `baseEntity` entries, each connecting with its own `clientId` (a separate Entra ID app registration with its own Graph API permissions), and restrict each gateway credential to one of them with `baseEntities`:

```json
{
  "scimgateway": {
    "auth": {
      "bearerToken": [
        { "token": "process.env.IDP_TOKEN", "readOnly": false, "baseEntities": ["provisioning"] },
        { "token": "process.env.ADMIN_TOKEN", "readOnly": false, "baseEntities": ["admin"] }
      ]
    }
  },
  "endpoint": {
    "entity": {
      "provisioning": {
        "connection": { "baseUrls": [], "auth": { "type": "oauth", "options": { "azureTenantId": "<tenant-id>", "clientId": "<provisioning-app-id>", "clientSecret": "process.env.PROVISIONING_SECRET" } } }
      },
      "admin": {
        "connection": { "baseUrls": [], "auth": { "type": "oauth", "options": { "azureTenantId": "<tenant-id>", "clientId": "<admin-app-id>", "clientSecret": "process.env.ADMIN_SECRET" } } }
      }
    }
  }
}
```

- The provisioning app registration (`<provisioning-app-id>`) gets the base user/group permissions and only `Read` permissions for roles, MFA and access packages. The IdP uses `https://<host>/provisioning/Users`. Its credential is `readOnly: false` because it must create and update users and groups; role, MFA and access package changes are refused by Graph because its app registration only has `Read` for those.
- The admin app registration (`<admin-app-id>`) also gets the `ReadWrite` permissions it needs. Only the admin credential can reach `https://<host>/admin/...`.
- Give callers that only read (reporting, log collection) a `readOnly` credential.
- Assign the `Global Administrator` role to an app registration only if it must manage users that hold admin roles; otherwise `User Administrator` is enough.

### Plugin Configuration

**`index.ts`:**

```ts
import './lib/plugin-entra-id.ts'
export {}
```

**`config/plugin-entra-id.json` (key sections):**

```json
{
  "scimgateway": {
    "scim": { "version": "2.0", "skipTypeConvert": true },
    "auth": {
      "basic": [
        {
          "username": "gwadmin",
          "password": "password",
          "readOnly": false
        }
      ]
    }
  },
  "endpoint": {
    "entity": {
      "undefined": {
        "connection": {
          "baseUrls": [],
          "auth": {
            "type": "oauth",
            "options": {
              "azureTenantId": "<Tenant ID>",
              "clientId": "<Application ID>",
              "clientSecret": "<Secret value>"
            }
          },
          "proxy": {
            "host": null,
            "username": null,
            "password": null
          }
        }
      }
    }
  }
}
```

`clientSecret` and any proxy passwords are automatically encrypted on the first connection. `skipTypeConvert: true` is needed when managing access packages (`entitlements`).

**Multi-tenant setup:**

```json
"endpoint": {
  "entity": {
    "undefined": { ... },
    "client-a":  { ... },
    "client-b":  { ... }
  }
}
```

### Using with Symantec/Broadcom (ConnectorXpress)

1. Start SCIM Gateway with `plugin-entra-id`
2. Open ConnectorXpress → Setup Data Sources → Add Layer7 → Base URL: `http://localhost:8881`
3. Import the endpoint type metadata: `node_modules/scimgateway/config/resources/Azure - ScimGateway.xml`
4. Create endpoint type `Azure - ScimGateway`

**Provisioning Manager endpoint example:**

```
Endpoint Name:              AzureAD-8881
User Name:                  gwadmin
Password:                   password
SCIM Authentication Method: HTTP Basic Authentication
SCIM Based URL:             http://localhost:8881
```

---

## API Gateway

SCIM Gateway doubles as a general API gateway via the `/api` path (no SCIM schema required):

```
GET    /api
GET    /api?<query>
GET    /api/{id}
POST   /api           + body
PUT    /api/{id}      + body
PATCH  /api/{id}      + body
DELETE /api/{id}
```

With `baseEntity`: `/<baseEntity>/api`

A public (unauthenticated) API path is also available:

```
GET /pub/api?model=Tesla
```

See `lib/plugin-api.ts` for a complete example.

---

## Building Custom Plugins

**Recommended editor:** [Visual Studio Code](https://code.visualstudio.com/) — provides IntelliSense for all `scimgateway` methods.

### Using an AI Coding Agent

SCIM Gateway ships guidance that lets an AI coding agent (GitHub Copilot, Claude Code, OpenAI Codex, Cursor, ...) build, test and debug a plugin for your endpoint:

| File / folder | Content |
|---|---|
| `AGENTS.md` | Entry point: what the project is, rules for agents, which doc to read for which task |
| `docs/agents/` | Plugin recipe, handler contracts, request flow, HelperRest, schema, configuration, troubleshooting, a review checklist, a plugin template and a SCIM smoke-test script |
| Agent Skills | Type `/` in agent chat to list and start available skills: `/scimgateway-new-plugin`, `/scimgateway-debug-plugin`, `/scimgateway-schema` (step-by-step procedures) |

**Setup.** After `bun install scimgateway`, the `postinstall` script copies these into your project:

- `AGENTS.md` (only if missing) and `CLAUDE.md` containing `@AGENTS.md` (only if missing). If your project already has its own `CLAUDE.md`, add the line `@AGENTS.md` to it
- `docs/agents/` (updated on every install)
- the skills to `.github/skills/` (GitHub Copilot), `.claude/skills/` (Claude Code) and `.agents/skills/` (OpenAI Codex), updated on every install

Most agents read `AGENTS.md` (Claude Code: `CLAUDE.md`) and discover the skills automatically when you open the project folder; no further configuration is needed. If your agent does not, tell it to read `AGENTS.md` first. Skills can also be started explicitly, e.g. `/scimgateway-new-plugin` in GitHub Copilot or Claude Code.

**Example prompts:**

```text
Build a SCIM Gateway plugin for our HR REST API. API docs: https://hr.example.com/api/docs
Users only, no groups. Authentication is an API key in the X-API-Key header.

My plugin-acme returns 404 when Entra ID provisions users. Find out why and fix it.

Publish our custom attributes badgeNumber and costCenter in the SCIM schema for plugin-acme.
```

**What a session looks like:**

1. **Questions.** The agent asks about your endpoint before writing code: API docs, how the gateway authenticates to it, the unique user id and login attribute, which attributes to support, paging, delete or disable, groups, plugin name and port. It does not guess API paths or credentials.
2. **Build.** It creates `lib/plugin-<name>.ts` + `config/plugin-<name>.json` from the closest example or the template, implementing the handlers step by step.
3. **Test.** It starts the plugin and runs the SCIM smoke test (`docs/agents/scim-smoke-test.ts`) against your sandbox endpoint, or against a mock of the API if no sandbox is available, and fixes what fails.
4. **Hand-over.** It reports which endpoint calls each operation makes, the permissions the endpoint account needs, the assumptions it made, and the test results.

**Review before production.** A passing smoke test shows the plugin speaks SCIM correctly; it is not a security review. Have a person review the hand-over report and the code with the checklist in [docs/agents/reviewing-a-plugin.md](docs/agents/reviewing-a-plugin.md) (least-privilege endpoint account, secrets, delete behavior, injection, error handling), and test with your real identity provider in a test environment first.

Note: `docs/agents/`, the skills and the example `lib/plugin-*.ts` files are overwritten on every install. Keep your own plugins under your own prefix (e.g. `plugin-acme`).

### Setup

1. Copy the closest matching example plugin (e.g. `lib/plugin-mssql.ts` + `config/plugin-mssql.json`) and rename both with your prefix (e.g. `plugin-mine`).
   For a REST API with its own data model, start from the template instead: `docs/agents/plugin-template.ts` + `docs/agents/plugin-template.json` (copy them to `lib/plugin-mine.ts` and `config/plugin-mine.json`). It implements all user and group methods against an example API; replace the paths and attribute mapping marked `TODO`. See [docs/agents/plugin-template.md](docs/agents/plugin-template.md)
2. Set a unique `port` in `config/plugin-mine.json`
3. Add your plugin to `index.ts`: `import './lib/plugin-mine.ts'`
4. Start the gateway and verify, e.g. `bun docs/agents/scim-smoke-test.ts --url http://localhost:<port> --write --groups` (see [docs/agents/testing.md](docs/agents/testing.md))

### Mandatory Plugin Initialization

```ts
// start - mandatory plugin initialization
import { ScimGateway, HelperRest } from 'scimgateway'
const scimgateway = new ScimGateway()
const helper = new HelperRest(scimgateway)  // include if using REST
const config = scimgateway.getConfig()
scimgateway.authPassThroughAllowed = false
scimgateway.pluginAndOrFilterEnabled = false
// end - mandatory plugin initialization
```

### Attributes and Schema

Only `id` and `userName` (users) and `id` and `displayName` (groups) are required. The gateway does not validate or strip other attributes: a plugin can use standard SCIM attributes where identity providers expect them (`name`, `emails`, `active`, ...) and the endpoint's own attribute names for everything else.

Clients discover the supported attributes from `GET /Schemas`. To publish a schema that matches your endpoint:

- **`endpoint.map.user` / `endpoint.map.group`** in the configuration file (used by `endpointMapper`): the default user/group schema is replaced by one generated from the mapping. A `schema` object per attribute overrides the generated properties, e.g. `description` or `x-agent-schema` for AI/MCP clients (see `plugin-generic`, `plugin-ldap` and `plugin-entra-id`). A plugin that maps attributes in code can still use `endpoint.map` only to generate the schema.
- **A custom `scimdef-v2.json`** (or `scimdef-v1.json`): copy `node_modules/scimgateway/lib/scimdef-v2.json` to your `lib/` and edit it. The gateway uses the copy when it finds it next to the plugin.

Details: [docs/agents/schema.md](docs/agents/schema.md).

### Implementation Order

Build and test incrementally:

1. **`getGroups`** — return empty response to disable group handling initially (see `plugin-saphana` for a groups-free example)
2. **`getUsers`** — retrieve all accounts and a single account by filter
3. **`createUser`** — create new accounts
4. **`deleteUser`** — delete accounts
5. **`modifyUser`** — update accounts
6. **`getGroups`** — re-enable with real logic if groups are supported
7. **`createGroup`**, **`deleteGroup`**, **`modifyGroup`** — group lifecycle

What each method receives and must return: [docs/agents/plugin-api-reference.md](docs/agents/plugin-api-reference.md). Which methods the gateway calls for each SCIM request: [docs/agents/architecture.md](docs/agents/architecture.md).

### Plugin Methods

**SCIM methods (implement in your plugin):**

| Method | Description |
|---|---|
| `scimgateway.getUsers()` | Retrieve users (all or filtered) |
| `scimgateway.createUser()` | Create a new user |
| `scimgateway.deleteUser()` | Delete a user |
| `scimgateway.modifyUser()` | Update user attributes |
| `scimgateway.getGroups()` | Retrieve groups (all or filtered) |
| `scimgateway.createGroup()` | Create a new group |
| `scimgateway.deleteGroup()` | Delete a group |
| `scimgateway.modifyGroup()` | Update group members/attributes |
| `scimgateway.getEntitlements()` | Retrieve entitlements (e.g., Entra ID licenses) |
| `scimgateway.getRoles()` | Retrieve roles (e.g., Entra ID PIM roles) |

**API Gateway methods:**

| Method | Path |
|---|---|
| `scimgateway.getApi()` | `GET /api` |
| `scimgateway.postApi()` | `POST /api` |
| `scimgateway.putApi()` | `PUT /api/{id}` |
| `scimgateway.patchApi()` | `PATCH /api/{id}` |
| `scimgateway.deleteApi()` | `DELETE /api/{id}` |
| `scimgateway.publicApi()` | `GET /pub/api` (no auth) |

Use VS Code IntelliSense on any method for inline documentation and type information.

### HelperRest

`HelperRest` provides a unified REST client for plugins with built-in support for authentication, retries, failover, and proxies.

```ts
helper.doRequest(baseEntity, method, path, body?, ctx?, options?)
```

- `baseEntity` — `'undefined'` if not used; must match a key in `endpoint.entity`
- `method` — `GET`, `POST`, `PATCH`, `PUT`, `DELETE`
- `path` — full URL or path appended to `baseUrl`
- `body` — optional request body
- `ctx` — optional, passes the `Authorization` header for PassThrough auth
- `options` — optional overrides for connection settings

**Endpoint connection structure:**

```json
"endpoint": {
  "entity": {
    "undefined": {
      "connection": {
        "baseUrls": ["https://api.example.com"],
        "auth": {
          "type": "basic|oauth|token|bearer|oauthSamlBearer|oauthJwtBearer",
          "options": { ... }
        },
        "options": {
          "headers": {},
          "tls": {}
        },
        "proxy": {}
      }
    }
  }
}
```

TLS files (`key`, `cert`, `ca`) are located in `config/certs/` unless an absolute path is given.

#### Basic Auth

```json
"connection": {
  "baseUrls": ["https://localhost:8880"],
  "auth": {
    "type": "basic",
    "options": {
      "username": "gwadmin",
      "password": "password"
    }
  },
  "options": {
    "tls": { "rejectUnauthorized": false, "ca": "ca.pem" }
  }
}
```

#### Entra ID — Client Secret

```json
"connection": {
  "baseUrls": [],
  "auth": {
    "type": "oauth",
    "options": {
      "azureTenantId": "<tenant-id>",
      "clientId": "<client-id>",
      "clientSecret": "<client-secret>"
    }
  }
}
```

#### Entra ID — Certificate Secret

```json
"connection": {
  "baseUrls": [],
  "auth": {
    "type": "oauthJwtBearer",
    "options": {
      "azureTenantId": "<tenant-id>",
      "clientId": "<client-id>",
      "tls": {
        "key": "key.pem",
        "cert": "cert.pem"
      }
    }
  }
}
```

#### Entra ID — Federated Credentials (no secrets - internal JWKS)

```json
"connection": {
  "baseUrls": [],
  "auth": {
    "type": "oauthJwtBearer",
    "options": {
      "azureTenantId": "<tenant-id>",
      "fedCred": {
        "issuer": "<https://FQDN-scimgateway>",
        "subject": "<entra-application-client-id>",
        "name": "<entra-fed-cred-unique-name>"
      }
    }
  }
}
```

> `issuer` is the gateway's public base URL (e.g. `https://scimgateway.my-company.com`) and `name` a unique name (e.g. `plugin-entra-id`). The `issuer`, `subject` (Entra issuer-value), and `name` must match the Federated Credentials configured in Entra ID (scenario: "Other issuer"). The gateway must be reachable from the internet at the `issuer` URL, or use Azure Relay for outbound-only communication.

#### General OAuth (Client Credentials)

```json
"connection": {
  "baseUrls": ["https://api.example.com"],
  "auth": {
    "type": "oauth",
    "options": {
      "tokenUrl": "https://idp.example.com/oauth/token",
      "clientId": "<client-id>",
      "clientSecret": "<client-secret>"
    }
  }
}
```

Use VS Code IntelliSense on `HelperRest.doRequest()` for full type and option documentation. Error handling, retries, all auth types and OData paging: [docs/agents/helper-rest.md](docs/agents/helper-rest.md).

---

## License

MIT © [Jarle Elshaug](https://www.elshaug.xyz)

---

## Change Log

For a detailed history of changes, please see the [Change Log](https://github.com/jelhub/scimgateway/blob/master/CHANGELOG.md).
