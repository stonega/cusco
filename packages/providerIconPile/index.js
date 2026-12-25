import Matter from './matter.js';

const DEFAULT_MAX_PROVIDER_ICONS = 8;
const ICON_FLOOR_INSET = 4;
const ICON_WALL_INSET = 4;
const ICON_WALL_INSET_MIN_WIDTH = 48;
export const ICON_CORNER_RADIUS_RATIO = 0.24;
const CORNER_SEGMENTS = 6; // Even: places a vertex at 45° so rounded tiles never balance on a 45° bevel
const MATTER_BASE_STEP_SECONDS = 1 / 120;
const MATTER_BASE_STEP_MILLISECONDS = MATTER_BASE_STEP_SECONDS * 1000;
const STEP_EPSILON_SECONDS = 1e-9;
const MAX_ELAPSED_SECONDS = 0.25;
const MAX_ARRANGE_STEPS = 8 * 120;
const BOUNDARY_THICKNESS = 256;
const WALL_TOP = -2048;
const MATTER_VELOCITY_SCALE = 60;
const GRAVITY_Y = 1.45;
const GRAVITY_SCALE = 0.001;
const ICON_DENSITY = 0.001;
const ICON_FRICTION = 0.45;
const ICON_FRICTION_STATIC = 0.75;
const ICON_FRICTION_AIR = 0.005;
const ICON_RESTITUTION = 0.18;
const FLOOR_FRICTION = 0.55;
const FLOOR_FRICTION_STATIC = 0.85;
const FLOOR_RESTITUTION = 0.16;
const WALL_FRICTION = 0.35;
const WALL_FRICTION_STATIC = 0.5;
const WALL_RESTITUTION = 0.18;
const CONTACT_SLOP = 0.03;
const CONTACT_ANGULAR_DAMPING_RATE = 4.0;
const CONTACT_LINEAR_DAMPING_RATE = 1.5;
const CONTACT_ANGULAR_DECAY = Math.exp(-CONTACT_ANGULAR_DAMPING_RATE * MATTER_BASE_STEP_SECONDS);
const CONTACT_LINEAR_DECAY = Math.exp(-CONTACT_LINEAR_DAMPING_RATE * MATTER_BASE_STEP_SECONDS);
const SLEEP_MAX_LINEAR_SPEED = 14;
const SLEEP_MAX_ANGULAR_SPEED = 0.35;
const SLEEP_POSITION_DRIFT = 0.35;
const SLEEP_ANGLE_DRIFT = 0.012;
const SLEEP_SETTLE_SECONDS = 0.24;
const WAKE_LINEAR_SPEED = 5;
const WAKE_ANGULAR_SPEED = 0.18;
const MAX_SAFETY_SPEED = 2400 / MATTER_VELOCITY_SCALE;
const RESTING_VELOCITY_THRESHOLD = 0.9;
const DROP_LANES = [0.28, 0.32, 0.24, 0.36, 0.26, 0.34, 0.22, 0.30];

const { Bodies, Body, Composite, Engine, Resolver, Sleeping } = Matter;
Resolver._restingThresh = RESTING_VELOCITY_THRESHOLD;
const simulations = new WeakMap();

function clamp(value, minimum, maximum) {
    return Math.min(maximum, Math.max(minimum, value));
}

function stableUnitValue(value) {
    let hash = 2166136261;

    for (const character of String(value)) {
        hash ^= character.codePointAt(0);
        hash = Math.imul(hash, 16777619);
    }

    return (hash >>> 0) / 0xffffffff;
}

function normalizedAngle(angle) {
    return Math.atan2(Math.sin(angle), Math.cos(angle));
}

function cardDimensions(width, height) {
    return {
        width: Math.max(1, Number(width) || 1),
        height: Math.max(1, Number(height) || 1),
    };
}

function wallInsetForWidth(width) {
    return width > ICON_WALL_INSET_MIN_WIDTH ? ICON_WALL_INSET : 0;
}

function roundedSquareVertices(size) {
    const half = size / 2;
    const radius = Math.min(size * ICON_CORNER_RADIUS_RATIO, half * 0.5);
    const inner = half - radius;
    const corners = [
        { cx: inner, cy: inner, start: 0 },
        { cx: -inner, cy: inner, start: Math.PI / 2 },
        { cx: -inner, cy: -inner, start: Math.PI },
        { cx: inner, cy: -inner, start: (3 * Math.PI) / 2 },
    ];
    const vertices = [];

    for (const { cx, cy, start } of corners) {
        for (let step = 0; step <= CORNER_SEGMENTS; step += 1) {
            const theta = start + (step / CORNER_SEGMENTS) * (Math.PI / 2);
            vertices.push({
                x: cx + Math.cos(theta) * radius,
                y: cy + Math.sin(theta) * radius,
            });
        }
    }

    return vertices;
}

function resetRestState(physicsBody) {
    physicsBody.plugin.cuscoRestAnchor = null;
    physicsBody.plugin.cuscoRestSeconds = 0;
    physicsBody.plugin.cuscoSupportedBy = null;
}

function wakeBody(physicsBody) {
    if (physicsBody.isSleeping)
        Sleeping.set(physicsBody, false);

    resetRestState(physicsBody);
}

function createBoundaries(width, height) {
    const wallInset = wallInsetForWidth(width);
    const floorTop = height - ICON_FLOOR_INSET;
    const wallBottom = height + BOUNDARY_THICKNESS;
    const wallHeight = wallBottom - WALL_TOP;
    const wallCenterY = WALL_TOP + wallHeight / 2;

    return [
        Bodies.rectangle(
            width / 2,
            floorTop + BOUNDARY_THICKNESS / 2,
            width + BOUNDARY_THICKNESS * 2,
            BOUNDARY_THICKNESS,
            {
                isStatic: true,
                friction: FLOOR_FRICTION,
                frictionStatic: FLOOR_FRICTION_STATIC,
                restitution: FLOOR_RESTITUTION,
                slop: CONTACT_SLOP,
                label: 'provider-icon-floor',
            },
        ),
        Bodies.rectangle(
            wallInset - BOUNDARY_THICKNESS / 2,
            wallCenterY,
            BOUNDARY_THICKNESS,
            wallHeight,
            {
                isStatic: true,
                friction: WALL_FRICTION,
                frictionStatic: WALL_FRICTION_STATIC,
                restitution: WALL_RESTITUTION,
                slop: CONTACT_SLOP,
                label: 'provider-icon-left-wall',
            },
        ),
        Bodies.rectangle(
            width - wallInset + BOUNDARY_THICKNESS / 2,
            wallCenterY,
            BOUNDARY_THICKNESS,
            wallHeight,
            {
                isStatic: true,
                friction: WALL_FRICTION,
                frictionStatic: WALL_FRICTION_STATIC,
                restitution: WALL_RESTITUTION,
                slop: CONTACT_SLOP,
                label: 'provider-icon-right-wall',
            },
        ),
    ];
}

function createMatterBody(viewBody) {
    const physicsBody = Body.create({
        position: {
            x: viewBody.x + viewBody.size / 2,
            y: viewBody.y + viewBody.size / 2,
        },
        vertices: roundedSquareVertices(viewBody.size),
        label: `provider-icon:${viewBody.providerId}`,
        density: ICON_DENSITY,
        friction: ICON_FRICTION,
        frictionAir: ICON_FRICTION_AIR,
        frictionStatic: ICON_FRICTION_STATIC,
        restitution: ICON_RESTITUTION,
        slop: CONTACT_SLOP,
    });

    Body.setAngle(physicsBody, Number(viewBody.angle) || 0);
    Body.setVelocity(physicsBody, {
        x: (Number(viewBody.vx) || 0) / MATTER_VELOCITY_SCALE,
        y: (Number(viewBody.vy) || 0) / MATTER_VELOCITY_SCALE,
    });
    Body.setAngularVelocity(
        physicsBody,
        (Number(viewBody.angularVelocity) || 0) / MATTER_VELOCITY_SCALE,
    );
    physicsBody.plugin.cuscoEnteredCard = physicsBody.bounds.min.y >= 0;
    resetRestState(physicsBody);

    return physicsBody;
}

function createSimulation(viewBodies, width, height) {
    const engine = Engine.create({
        enableSleeping: false,
        positionIterations: 12,
        velocityIterations: 10,
        constraintIterations: 4,
    });
    engine.gravity.x = 0;
    engine.gravity.y = GRAVITY_Y;
    engine.gravity.scale = GRAVITY_SCALE;

    const physicsBodies = viewBodies.map(createMatterBody);
    const boundaries = createBoundaries(width, height);
    Composite.add(engine.world, [...boundaries, ...physicsBodies]);

    return {
        engine,
        viewBodies: [...viewBodies],
        physicsBodies,
        boundaries,
        width,
        height,
        accumulatorSeconds: 0,
    };
}

function simulationMatchesBodies(simulation, viewBodies) {
    return simulation.viewBodies.length === viewBodies.length
        && simulation.viewBodies.every((body, index) => body === viewBodies[index]);
}

function constrainBodyAfterResize(physicsBody, width, height) {
    const wallInset = wallInsetForWidth(width);
    const leftBound = wallInset;
    const rightBound = width - wallInset;
    const availableWidth = rightBound - leftBound;
    const bodyWidth = physicsBody.bounds.max.x - physicsBody.bounds.min.x;
    let translationX = 0;

    if (bodyWidth > availableWidth)
        translationX = width / 2 - physicsBody.position.x;
    else if (physicsBody.bounds.min.x < leftBound)
        translationX = leftBound - physicsBody.bounds.min.x;
    else if (physicsBody.bounds.max.x > rightBound)
        translationX = rightBound - physicsBody.bounds.max.x;

    const floorTop = height - ICON_FLOOR_INSET;
    const translationY = physicsBody.bounds.max.y > floorTop
        ? floorTop - physicsBody.bounds.max.y
        : 0;

    if (translationX !== 0 || translationY !== 0)
        Body.translate(physicsBody, { x: translationX, y: translationY });

    wakeBody(physicsBody);
}

function resizeSimulation(simulation, width, height) {
    for (const boundary of simulation.boundaries)
        Composite.remove(simulation.engine.world, boundary);

    simulation.boundaries = createBoundaries(width, height);
    Composite.add(simulation.engine.world, simulation.boundaries);
    for (const physicsBody of simulation.physicsBodies)
        constrainBodyAfterResize(physicsBody, width, height);

    simulation.width = width;
    simulation.height = height;
    simulation.accumulatorSeconds = 0;
}

function simulationFor(viewBodies, width, height) {
    let simulation = simulations.get(viewBodies);

    if (!simulation || !simulationMatchesBodies(simulation, viewBodies)) {
        simulation = createSimulation(viewBodies, width, height);
        simulations.set(viewBodies, simulation);
    } else if (simulation.width !== width || simulation.height !== height) {
        resizeSimulation(simulation, width, height);
    }

    return simulation;
}

function syncViewBodies(simulation) {
    for (let index = 0; index < simulation.viewBodies.length; index += 1) {
        const viewBody = simulation.viewBodies[index];
        const physicsBody = simulation.physicsBodies[index];
        const stopped = physicsBody.isSleeping;

        viewBody.x = physicsBody.position.x - viewBody.size / 2;
        viewBody.y = physicsBody.position.y - viewBody.size / 2;
        viewBody.angle = normalizedAngle(physicsBody.angle);
        viewBody.vx = stopped ? 0 : physicsBody.velocity.x * MATTER_VELOCITY_SCALE;
        viewBody.vy = stopped ? 0 : physicsBody.velocity.y * MATTER_VELOCITY_SCALE;
        viewBody.angularVelocity = stopped
            ? 0
            : physicsBody.angularVelocity * MATTER_VELOCITY_SCALE;
    }
}

function containSimulationBodies(simulation) {
    const wallInset = wallInsetForWidth(simulation.width);
    const leftBound = wallInset;
    const rightBound = simulation.width - wallInset;
    const availableWidth = rightBound - leftBound;

    for (const physicsBody of simulation.physicsBodies) {
        if (physicsBody.bounds.min.y >= 0)
            physicsBody.plugin.cuscoEnteredCard = true;

        if (physicsBody.isSleeping)
            continue;

        const bodyWidth = physicsBody.bounds.max.x - physicsBody.bounds.min.x;
        let translationX = 0;
        let translationY = 0;

        if (bodyWidth > availableWidth)
            translationX = simulation.width / 2 - physicsBody.position.x;
        else if (physicsBody.bounds.min.x < leftBound)
            translationX = leftBound - physicsBody.bounds.min.x;
        else if (physicsBody.bounds.max.x > rightBound)
            translationX = rightBound - physicsBody.bounds.max.x;

        if (physicsBody.plugin.cuscoEnteredCard && physicsBody.bounds.min.y < 0)
            translationY = -physicsBody.bounds.min.y;

        if (translationX !== 0 || translationY !== 0)
            Body.translate(physicsBody, { x: translationX, y: translationY });

        let vx = clamp(physicsBody.velocity.x, -MAX_SAFETY_SPEED, MAX_SAFETY_SPEED);
        let vy = clamp(physicsBody.velocity.y, -MAX_SAFETY_SPEED, MAX_SAFETY_SPEED);

        if ((translationX < 0 && vx > 0) || (translationX > 0 && vx < 0))
            vx = -vx * WALL_RESTITUTION;
        if (translationY > 0 && vy < 0)
            vy = -vy * WALL_RESTITUTION;

        if (vx !== physicsBody.velocity.x || vy !== physicsBody.velocity.y)
            Body.setVelocity(physicsBody, { x: vx, y: vy });
    }
}

function applyContactDynamicsAndEquilibrium(simulation) {
    const contacting = new Set();
    const neighbors = new Map();

    for (const pair of simulation.engine.pairs.list) {
        if (!pair.isActive)
            continue;

        const bodyA = pair.bodyA.parent;
        const bodyB = pair.bodyB.parent;

        if (!bodyA.isStatic)
            contacting.add(bodyA);
        if (!bodyB.isStatic)
            contacting.add(bodyB);

        if (!bodyA.isStatic && !bodyB.isStatic) {
            if (!neighbors.has(bodyA))
                neighbors.set(bodyA, []);
            if (!neighbors.has(bodyB))
                neighbors.set(bodyB, []);
            neighbors.get(bodyA).push(bodyB);
            neighbors.get(bodyB).push(bodyA);
        }
    }

    // Wake sleeping bodies touched by a moving awake body and propagate through contact islands
    const wakeQueue = [];
    for (const [body, peers] of neighbors) {
        if (!body.isSleeping)
            continue;

        for (const peer of peers) {
            if (peer.isSleeping)
                continue;

            const peerSpeed = Math.hypot(peer.velocity.x, peer.velocity.y) * MATTER_VELOCITY_SCALE;
            const peerAngular = Math.abs(peer.angularVelocity) * MATTER_VELOCITY_SCALE;
            if (peerSpeed > WAKE_LINEAR_SPEED || peerAngular > WAKE_ANGULAR_SPEED) {
                wakeQueue.push(body);
                break;
            }
        }
    }

    // Wake any sleeping body if a body it was resting on is currently awake and moving
    for (const physicsBody of simulation.physicsBodies) {
        if (!physicsBody.isSleeping || !physicsBody.plugin.cuscoSupportedBy)
            continue;

        for (const support of physicsBody.plugin.cuscoSupportedBy) {
            if (support.isSleeping)
                continue;

            const supportSpeed = Math.hypot(support.velocity.x, support.velocity.y) * MATTER_VELOCITY_SCALE;
            const supportAngular = Math.abs(support.angularVelocity) * MATTER_VELOCITY_SCALE;
            if (supportSpeed > WAKE_LINEAR_SPEED || supportAngular > WAKE_ANGULAR_SPEED) {
                wakeQueue.push(physicsBody);
                break;
            }
        }
    }

    while (wakeQueue.length > 0) {
        const body = wakeQueue.pop();
        if (!body.isSleeping)
            continue;

        wakeBody(body);
        for (const peer of neighbors.get(body) ?? []) {
            if (peer.isSleeping)
                wakeQueue.push(peer);
        }
        for (const candidate of simulation.physicsBodies) {
            if (candidate.isSleeping && candidate.plugin.cuscoSupportedBy?.has(body))
                wakeQueue.push(candidate);
        }
    }

    // Surface rolling resistance & contact hysteresis only while touching a surface
    for (const physicsBody of contacting) {
        if (physicsBody.isSleeping)
            continue;

        Body.setAngularVelocity(physicsBody, physicsBody.angularVelocity * CONTACT_ANGULAR_DECAY);
        Body.setVelocity(physicsBody, {
            x: physicsBody.velocity.x * CONTACT_LINEAR_DECAY,
            y: physicsBody.velocity.y,
        });
    }

    // Put bodies to rest only after sustained true static equilibrium (position + angle drift window)
    for (const physicsBody of simulation.physicsBodies) {
        if (physicsBody.isSleeping)
            continue;

        const speed = Math.hypot(physicsBody.velocity.x, physicsBody.velocity.y) * MATTER_VELOCITY_SCALE;
        const angularSpeed = Math.abs(physicsBody.angularVelocity) * MATTER_VELOCITY_SCALE;

        if (physicsBody.plugin.cuscoEnteredCard
            && speed <= SLEEP_MAX_LINEAR_SPEED
            && angularSpeed <= SLEEP_MAX_ANGULAR_SPEED) {
            const anchor = physicsBody.plugin.cuscoRestAnchor;

            if (!anchor) {
                physicsBody.plugin.cuscoRestAnchor = {
                    x: physicsBody.position.x,
                    y: physicsBody.position.y,
                    angle: physicsBody.angle,
                };
                physicsBody.plugin.cuscoRestSeconds = 0;
            } else if (Math.hypot(physicsBody.position.x - anchor.x, physicsBody.position.y - anchor.y) > SLEEP_POSITION_DRIFT
                || Math.abs(physicsBody.angle - anchor.angle) > SLEEP_ANGLE_DRIFT) {
                physicsBody.plugin.cuscoRestAnchor = {
                    x: physicsBody.position.x,
                    y: physicsBody.position.y,
                    angle: physicsBody.angle,
                };
                physicsBody.plugin.cuscoRestSeconds = 0;
            } else {
                physicsBody.plugin.cuscoRestSeconds += MATTER_BASE_STEP_SECONDS;
                if (physicsBody.plugin.cuscoRestSeconds >= SLEEP_SETTLE_SECONDS) {
                    const peers = neighbors.get(physicsBody);
                    physicsBody.plugin.cuscoSupportedBy = peers?.length ? new Set(peers) : null;
                    Sleeping.set(physicsBody, true);
                }
            }
        } else {
            resetRestState(physicsBody);
        }
    }
}

function advanceSimulation(simulation, elapsedSeconds) {
    const clampedElapsed = clamp(
        Number(elapsedSeconds) || 0,
        0,
        MAX_ELAPSED_SECONDS,
    );
    simulation.accumulatorSeconds += clampedElapsed;

    while (simulation.accumulatorSeconds + STEP_EPSILON_SECONDS >= MATTER_BASE_STEP_SECONDS) {
        Engine.update(simulation.engine, MATTER_BASE_STEP_MILLISECONDS);
        containSimulationBodies(simulation);
        applyContactDynamicsAndEquilibrium(simulation);
        simulation.accumulatorSeconds = Math.max(
            0,
            simulation.accumulatorSeconds - MATTER_BASE_STEP_SECONDS,
        );

        if (simulation.physicsBodies.every((body) => body.isSleeping)) {
            simulation.accumulatorSeconds = 0;
            break;
        }
    }

    syncViewBodies(simulation);
    return simulation.physicsBodies.some((body) => !body.isSleeping);
}

function stopSimulation(simulation) {
    for (const physicsBody of simulation.physicsBodies) {
        Body.setVelocity(physicsBody, { x: 0, y: 0 });
        Body.setAngularVelocity(physicsBody, 0);
        Sleeping.set(physicsBody, true);
        resetRestState(physicsBody);
    }

    simulation.accumulatorSeconds = 0;
    syncViewBodies(simulation);
}

export function providerIdsForUsageBreakdown(
    breakdown,
    maximum = DEFAULT_MAX_PROVIDER_ICONS,
) {
    const providerIds = [];
    const seen = new Set();
    const limit = Math.max(0, Math.floor(Number(maximum) || 0));

    if (limit === 0)
        return providerIds;

    for (const entry of Array.isArray(breakdown) ? breakdown : []) {
        const providerId = String(entry?.providerId ?? '').trim();

        if (!providerId || seen.has(providerId))
            continue;

        seen.add(providerId);
        providerIds.push(providerId);

        if (providerIds.length >= limit)
            break;
    }

    return providerIds;
}

export function createProviderIconBodies(providerIds, width) {
    const cardWidth = Math.max(1, Number(width) || 1);
    const wallInset = wallInsetForWidth(cardWidth);
    const ids = Array.isArray(providerIds) ? providerIds : [];
    const bodies = [];

    for (let index = 0; index < ids.length; index += 1) {
        const providerId = ids[index];
        const sizeVariation = stableUnitValue(`${providerId}:${index}:size`);
        const requestedSize = 34 + Math.round(sizeVariation * 8);
        const size = Math.min(requestedSize, Math.max(1, cardWidth - wallInset * 2));
        const minimumX = wallInset;
        const maximumX = Math.max(minimumX, cardWidth - wallInset - size);
        const lane = DROP_LANES[index % DROP_LANES.length];
        const launchCenter = cardWidth * lane;
        const launchOffset = (stableUnitValue(`${providerId}:${index}:x`) - 0.5) * 14;
        const x = clamp(launchCenter - size / 2 + launchOffset, minimumX, maximumX);

        // Stagger drop heights and guarantee non-overlapping spawn clearance in shared lanes
        let y = -size - 4 - index * 20;
        for (const previous of bodies) {
            const horizontalDistance = Math.abs(
                (x + size / 2) - (previous.x + previous.size / 2),
            );
            const clearanceX = (size + previous.size) * 0.65 + 4;
            if (horizontalDistance < clearanceX)
                y = Math.min(y, previous.y - size - 12);
        }

        const horizontalDirection = stableUnitValue(`${providerId}:${index}:vx`) - 0.5;
        const angleDirection = stableUnitValue(`${providerId}:${index}:angle`) - 0.5;

        bodies.push({
            providerId,
            size,
            x,
            y,
            vx: horizontalDirection * 16,
            vy: 15 + stableUnitValue(`${providerId}:${index}:vy`) * 20,
            angle: angleDirection * 0.45,
            angularVelocity: angleDirection * 0.9,
        });
    }

    return bodies;
}

export function stepProviderIconBodies(bodies, width, height, elapsedSeconds) {
    if (!Array.isArray(bodies) || bodies.length === 0)
        return false;

    const dimensions = cardDimensions(width, height);
    const simulation = simulationFor(bodies, dimensions.width, dimensions.height);
    return advanceSimulation(simulation, elapsedSeconds);
}

export function arrangeProviderIconBodies(bodies, width, height) {
    if (!Array.isArray(bodies) || bodies.length === 0)
        return [];

    const dimensions = cardDimensions(width, height);
    const simulation = simulationFor(bodies, dimensions.width, dimensions.height);
    let moving = true;

    for (let step = 0; step < MAX_ARRANGE_STEPS && moving; step += 1)
        moving = advanceSimulation(simulation, MATTER_BASE_STEP_SECONDS);

    if (moving)
        stopSimulation(simulation);

    return bodies;
}
