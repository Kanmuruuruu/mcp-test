# MCP Server — SSE + Bun

Serveur MCP distant avec transport SSE, authentification par api_key et session token.

## Stack
- **Runtime** : Bun (ou Node.js)
- **Transport** : SSE (Server-Sent Events)
- **SDK** : @modelcontextprotocol/sdk

## Démarrage

```bash
# Installer les dépendances
bun install

# Démarrer
bun run server.ts

# Dev (hot reload)
bun --watch server.ts
```

## Endpoints

| Méthode | Route | Description |
|---------|-------|-------------|
| GET | `/mcp` | Ouvre la connexion SSE |
| POST | `/mcp/message?sessionId=<id>` | Envoie un appel de tool |
| GET | `/health` | Statut du serveur |

## Tools disponibles

### 1. `connect`
Authentifie le client et retourne un session_token.
```json
{ "api_key": "key_demo_abc123" }
```

### 2. `get_customer`
Récupère un client par email.
```json
{ "session_token": "sess_...", "email": "jean@example.com" }
```

### 3. `create_invoice`
Crée une facture pour un client.
```json
{
  "session_token": "sess_...",
  "customer_id": "cust_001",
  "amount": 500.00,
  "description": "Prestation de conseil",
  "due_date": "2026-05-01"
}
```

## Clés API de démo

| Clé | Client | Plan |
|-----|--------|------|
| `key_demo_abc123` | Client Demo | pro |
| `key_test_xyz789` | Client Test | starter |

## Déploiement Docker

```bash
docker build -t mcp-server .
docker run -p 3000:3000 mcp-server
```

## Configuration Claude Desktop (test local)

```json
{
  "mcpServers": {
    "mon-outil": {
      "url": "http://localhost:3000/mcp"
    }
  }
}
```
