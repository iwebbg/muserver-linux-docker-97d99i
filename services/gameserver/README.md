# GameServer implementation boundary

Planned, not implemented or started by Compose yet. Owns the authoritative world,
players, monsters, combat and timers. It will have its own package and Dockerfile
when the runtime is introduced, following ConnectServer/DataServer isolation.

Owner decision: start with ONE GameServer process/container and a bounded pool
of Node worker_threads, not replicated GameServer instances behind a load balancer.
Keep one authoritative owner for mutable game state. Begin with a simulation
owner and offload measured, suitable CPU tasks with bounded queues and versioned
results; do not allow workers to mutate the same inventory or actor independently.
Workers/ticks/GC and message transfer costs need measurement. CPU-heavy operations
are not parallelized merely by async/await. Autoscaling/migrating world ownership
and multiple public GameServer ports are outside the current architecture.
