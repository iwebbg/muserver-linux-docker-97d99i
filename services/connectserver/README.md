# ConnectServer

Owns TCP connection greeting, realm list/selection, packet framing, configuration
and socket lifecycle. `npm start` starts this service. Its Docker build context
is this directory; it has no database dependency or cross-service code imports.
Tests use the root bounded runner (`unit`), not an unrestricted local command.
Existing realms configuration remains operator-managed. This is discovery only;
no GameServer public-port replication or load balancer is currently implemented.
