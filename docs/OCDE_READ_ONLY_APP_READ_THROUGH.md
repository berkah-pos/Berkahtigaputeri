# BERKAH POS — On-Demand Read-Through Architecture

**Status:** Architecture requirement / implementation not yet complete  
**Scope:** Store Owner and Store Manager viewing of data that remains authoritative on an installed BERKAH POS application.  
**Explicitly out of scope:** Uploading, copying, syncing, replicating, or storing the POS database or its operational records on the website/server.

## 1. Data ownership

The installed Android application is the only authoritative source of operational POS data. Its Room database remains local to the installation.

The website is limited to:
- Tenant user authentication and authorization.
- Purchase/activation identity and installed-application legitimacy.
- Displaying a live, on-demand response from the authorized installed application.
- Returning a clear unavailable/offline response when the installation cannot be reached.

The website/backend must not create operational tables or persist product, inventory, transaction, transaction-item, customer, supplier, expense, profit, or POS database records. No background data synchronization, bulk export, backup upload, event replication, analytics/telemetry ingestion, or historical warehouse is introduced.

## 2. Exactly two permitted tenant read operations

Store Owner and Store Manager are each scoped to exactly one tenant and can invoke only:

1. `READ_INVENTORY` — request current stock/inventory view.
2. `READ_TRANSACTIONS` — request transaction-history view.

All other operational actions are denied. No write operation exists in this protocol.

The two action identifiers are authorization scopes, not generic remote commands. The protocol must expose two fixed request types only. It must not accept arbitrary method names, SQL, file paths, command strings, scripts, UI actions, Android intents, setting changes, or device-management instructions.

## 3. On-demand request lifecycle

1. The tenant user signs in to the website.
2. The website authenticates the account and resolves the single authorized tenant membership on the server. A client-supplied tenant ID is never accepted as proof of scope.
3. The user opens Inventory or Transaction History. No operational data is requested until the user explicitly opens/refreshes that view.
4. The website creates a short-lived, single-use read request with: fixed scope, authorized tenant/store, target approved installation, expiry, nonce/request ID, and an ephemeral browser response key.
5. The installed application maintains an authenticated outbound connection when available, receives the pending read request, and validates the server signature, tenant/store/device binding, permitted scope, expiry, and replay protection.
6. The application reads the requested projection directly from its local Room database using read-only DAO queries. It must not change application state or perform operational mutations.
7. The response is encrypted for the authorized browser session and returned through the selected transport. The website renders the live result in memory.
8. The response is discarded when the view/session closes or expires. No server-side operational response cache, D1 row, log body, queue retention, or replay store is permitted. Only non-content security metadata may be audited (actor, tenant/store ID, installation ID, scope, request ID, timestamp, outcome and byte count).

## 4. Confidentiality and integrity

For remote access over the public internet, use a short-lived broker/relay connection initiated outbound by the Android installation. Android devices are commonly behind NAT/carrier networks, so an inbound browser connection to the device is not a safe general assumption.

Operational response payloads must be end-to-end encrypted from the installed application to the authorized browser session. The relay may route opaque ciphertext but must not decrypt, log, cache, or persist the payload. The server still validates the user's role, tenant, target installation, permitted scope, request expiry and request uniqueness before relaying a request.

Requests must be server-signed and bound to a target device, tenant/store, one of the two exact read scopes, request ID/nonce, expiry and browser public key. Responses must be authenticated by the installation's enrolled device identity and bound to the same request ID and scope.

No URL query parameters, analytics events, error logs, tracing spans, crash reports, or audit details may contain transaction or inventory content.

## 5. Transport options and availability

Two valid network topologies exist; choose one based on where the website user must be located:

- **Same-LAN direct transport:** browser and installed application communicate directly over the store's local network. No cloud relay carries operational responses. Limitation: owner/manager must be on that same reachable network; browser secure-context, local-network permission, TLS, device discovery, and Android lifecycle behavior require careful implementation.
- **Remote access through ephemeral encrypted relay:** the app initiates an outbound authenticated connection to a relay; the website sends a scoped request through it and receives end-to-end encrypted response frames. No operational data is persisted by the relay. Limitation: a transient encrypted data stream does pass through the relay; the app must be connected and reachable.

Do not implement scheduled sync as a fallback. If the installation is unavailable/offline, the website displays “Perangkat kasir tidak terhubung; data langsung belum tersedia” and offers retry. It must not display stale cached operational data as current.

## 6. Offline-first and application operation

Purchase activation/legitimacy must not turn the POS application into an always-online application.

The Application Owner approves the purchase/tenant association and the installation's cryptographic identity. The app receives a signed activation entitlement that it can verify locally and retain securely. Normal cashier/POS operation continues offline according to the app's existing offline-first behavior. A missing relay connection disables only remote read-through availability, not local POS operation.

The business/store name supplied at purchase is a human-readable purchase/tenant label. It is not an authentication secret and is not sufficient to approve an installation.

## 7. Purchase activation and installation legitimacy

Recommended activation sequence:

1. At purchase, the buyer provides the registered business/store name and purchase reference. The platform creates a tenant activation record and a one-time activation code/reference.
2. The app creates a cryptographic installation identity using Android Keystore and a random installation ID. The raw private key never leaves the device.
3. The app sends an activation request containing the purchase reference, installation ID, public-key identity/fingerprint, app identity/version, and a fresh server challenge proof.
4. The Application Owner reviews and approves the pending installation against the purchase record. Store Owner and Store Manager cannot approve devices or alter trust.
5. The control plane issues a signed, tenant/store/device-bound activation entitlement. The app verifies and stores it securely.
6. Entitlement renewal may require periodic connectivity, but any offline grace/expiry policy must be explicit and must not interrupt an otherwise valid local POS session solely because a temporary network is unavailable.

Do not trust a business name, client-supplied device ID, Android ID, or unverified app-generated string by itself. Approval depends on the purchase record plus proof of possession of the enrolled private key.

## 8. Authorization and revocation

- Store Owner and Store Manager accounts each have one tenant membership only.
- Server authorization is checked on every read request; hiding a UI control is not authorization.
- The app independently checks the signed request's tenant, store, target device, scope, expiry and replay status.
- Device approval/revocation remains Application Owner-only.
- A revoked or unapproved installation must not answer read requests.
- A read request cannot be used to invoke local UI navigation, checkout, payment, inventory mutation, backup, export, settings, device lifecycle, or arbitrary code.
- Security logs record only metadata, never operational payloads.

## 9. Acceptance criteria

- [ ] Store Owner can request only live inventory and transaction-history views for their single tenant.
- [ ] Store Manager can request only the same two live views for their single tenant.
- [ ] A third tenant, a different store outside the authorized scope, an unapproved device, or a revoked device is denied.
- [ ] A replayed, expired, tampered, wrong-scope, wrong-target, or wrong-tenant request is denied by both server and app.
- [ ] No database, inventory, transaction, or other operational record is uploaded or persisted on the website, relay, or D1.
- [ ] Relay carries ciphertext only; request/response payload bodies are not logged, cached, queued for retention, or stored.
- [ ] App uses read-only Room queries and no POS state changes occur in response to a read request.
- [ ] No screenshots, live-screen view, keystroke capture, employee session access, remote app operation, arbitrary command, or settings control exists.
- [ ] Local POS sales and cashier operation remain available offline; remote read-through reports unavailable when the app is not reachable.
- [ ] No automatic stale-data fallback is presented as current.
- [ ] Tests prove zero database writes and zero retained operational payloads for successful and denied read requests.
- [ ] Human privacy/security review confirms the live response is not recorded in browser storage, server logs, or telemetry.

## 10. Implementation decision still required

The transport cannot be finalized until the product requirement states whether Store Owner/Store Manager must access the installed POS:

- only while connected to the same store LAN; or
- from anywhere over the internet.

If remote access is required, an ephemeral encrypted relay is required for reliable browser-to-Android communication behind NAT/carrier networks. It transmits data temporarily but does not synchronize or persist it.
