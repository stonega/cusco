let registeredRenderMath = null;
let loadPromise = null;

export function registerMathRenderer(renderFn) {
    registeredRenderMath = renderFn;
}

export function getLoadedMathRenderer() {
    return registeredRenderMath;
}

export function loadMathRenderer() {
    if (registeredRenderMath)
        return Promise.resolve(registeredRenderMath);

    loadPromise ??= import('./render.js')
        .then((module) => {
            registeredRenderMath = module.renderMath;
            return registeredRenderMath;
        })
        .catch((error) => {
            loadPromise = null;
            throw error;
        });

    return loadPromise;
}
