import { createServer, IncomingMessage, ServerResponse } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { SSEServerTransport } from "@modelcontextprotocol/sdk/server/sse.js";
import { z } from "zod";

const PORT = process.env.PORT ? parseInt(process.env.PORT) : 3000;

const VALID_API_KEYS = new Map([
    ["key_demo_abc123", { clientName: "Client Demo", plan: "pro" }],
    ["key_test_xyz789", { clientName: "Client Test", plan: "starter" }],
]);

const activeSessions = new Map<string, {
    clientName: string;
    plan: string;
    expires_at: string;
}>();

const FAKE_CUSTOMERS = [
    { id: "cust_001", name: "Jean Dupont", email: "jean@example.com", plan: "pro", since: "2024-01-15" },
    { id: "cust_002", name: "Marie Martin", email: "marie@example.com", plan: "starter", since: "2024-03-20" },
    { id: "cust_003", name: "Paul Bernard", email: "paul@example.com", plan: "enterprise", since: "2023-11-01" },
];

const transports = new Map<string, SSEServerTransport>();

function validateSession(token: string) {
    const session = activeSessions.get(token);
    if (!session) return null;
    if (new Date(session.expires_at) < new Date()) {
        activeSessions.delete(token);
        return null;
    }
    return session;
}

// ─────────────────────────────────────────────────────────────
// FACTORY — nouvelle instance McpServer par connexion SSE
// ─────────────────────────────────────────────────────────────
function createMcpServer(): McpServer {
    const server = new McpServer({ name: "mon-outil-mcp", version: "1.0.0" });

    server.tool(
        "connect",
        `APPELLE CE TOOL EN PREMIER avant toute autre action.
     Envoie l'api_key du client pour obtenir un session_token valable 1h.
     Ce session_token est OBLIGATOIRE pour tous les autres tools.
     Sans lui, toutes les autres actions retourneront une erreur.`,
        { api_key: z.string().describe("La clé API fournie par l'équipe") },
        async ({ api_key }) => {
            const client = VALID_API_KEYS.get(api_key);
            if (!client) {
                return { content: [{ type: "text", text: JSON.stringify({ error: "api_key invalide." }) }], isError: true };
            }
            const session_token = `sess_${crypto.randomUUID().replace(/-/g, "")}`;
            const expires_at = new Date(Date.now() + 3600 * 1000).toISOString();
            activeSessions.set(session_token, { clientName: client.clientName, plan: client.plan, expires_at });
            console.log(`[AUTH] ✅ "${client.clientName}" connecté → ${session_token}`);
            return {
                content: [{
                    type: "text",
                    text: JSON.stringify({ session_token, expires_at, client_name: client.clientName, plan: client.plan, message: "Connecté. Utilise session_token pour les prochaines actions." })
                }]
            };
        }
    );

    server.tool(
        "get_customer",
        "Récupère les informations d'un client à partir de son email.",
        {
            session_token: z.string().describe("Token obtenu via connect"),
            email: z.string().email().describe("Email du client à rechercher"),
        },
        async ({ session_token, email }) => {
            if (!validateSession(session_token)) {
                return { content: [{ type: "text", text: JSON.stringify({ error: "Session invalide ou expirée. Rappelle connect." }) }], isError: true };
            }
            const customer = FAKE_CUSTOMERS.find((c) => c.email === email);
            if (!customer) {
                return { content: [{ type: "text", text: JSON.stringify({ error: `Aucun client trouvé pour ${email}` }) }], isError: true };
            }
            console.log(`[TOOL] get_customer → ${email}`);
            return { content: [{ type: "text", text: JSON.stringify(customer) }] };
        }
    );

    server.tool(
        "create_invoice",
        "Crée une facture pour un client existant. Retourne l'ID et l'URL de la facture.",
        {
            session_token: z.string().describe("Token obtenu via connect"),
            customer_id: z.string().describe("ID du client (obtenu via get_customer)"),
            amount: z.number().positive().describe("Montant en euros (ex: 150.00)"),
            description: z.string().describe("Description de la prestation facturée"),
            due_date: z.string().describe("Date d'échéance au format YYYY-MM-DD"),
        },
        async ({ session_token, customer_id, amount, description, due_date }) => {
            if (!validateSession(session_token)) {
                return { content: [{ type: "text", text: JSON.stringify({ error: "Session invalide ou expirée. Rappelle connect." }) }], isError: true };
            }
            const customer = FAKE_CUSTOMERS.find((c) => c.id === customer_id);
            if (!customer) {
                return { content: [{ type: "text", text: JSON.stringify({ error: `Client introuvable : ${customer_id}` }) }], isError: true };
            }
            const invoice_id = `inv_${Date.now()}`;
            const invoice = {
                invoice_id, customer_id, customer_name: customer.name,
                amount: `${amount.toFixed(2)}€`, description, due_date,
                status: "pending",
                pdf_url: `https://ton-api.com/invoices/${invoice_id}.pdf`,
                created_at: new Date().toISOString(),
            };
            console.log(`[TOOL] create_invoice → ${invoice_id} pour ${customer.name} (${amount}€)`);
            return { content: [{ type: "text", text: JSON.stringify({ ...invoice, message: `✅ Facture ${invoice_id} créée avec succès.` }) }] };
        }
    );

    return server;
}

// ─────────────────────────────────────────────────────────────
// SERVEUR HTTP
// ─────────────────────────────────────────────────────────────
const httpServer = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);

    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, x-session-id");
    res.setHeader("ngrok-skip-browser-warning", "true");

    if (req.method === "OPTIONS") { res.writeHead(204); res.end(); return; }

    // GET /mcp → ouvre la connexion SSE
    if (url.pathname === "/mcp" && req.method === "GET") {
        const transport = new SSEServerTransport("/mcp/message", res);
        transports.set(transport.sessionId, transport);
        transport.onclose = () => {
            transports.delete(transport.sessionId);
            console.log(`[SSE] Connexion fermée → ${transport.sessionId}`);
        };
        const server = createMcpServer(); // ✅ nouvelle instance par connexion
        await server.connect(transport);
        console.log(`[SSE] Nouvelle connexion → ${transport.sessionId}`);
        return;
    }

    // POST /mcp/message → appels de tools
    if (url.pathname === "/mcp/message" && req.method === "POST") {
        const sessionId = url.searchParams.get("sessionId") ?? "";
        const transport = transports.get(sessionId);
        if (!transport) { res.writeHead(404); res.end(JSON.stringify({ error: "Session introuvable" })); return; }
        await transport.handlePostMessage(req, res);
        return;
    }

    // GET /health
    if (url.pathname === "/health") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ status: "ok", sessions_actives: transports.size, uptime_seconds: Math.floor(process.uptime()) }));
        return;
    }

    res.writeHead(404);
    res.end("Not found");
});

httpServer.listen(PORT, () => {
    console.log(`\n🚀 MCP Server démarré sur http://localhost:${PORT}`);
    console.log(`   → SSE stream : GET  /mcp`);
    console.log(`   → Messages   : POST /mcp/message?sessionId=<id>`);
    console.log(`   → Health     : GET  /health\n`);
});
