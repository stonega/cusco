import { clone, deepFreeze, mergeMetadata, validateCatalog } from './validation.js';

export class CatalogSnapshot {
    constructor(data, schema, options = {}) {
        this.data = validateCatalog(data, schema, options);
        this.revision = this.data.revision;
        this._providersById = new Map();
        this._modelsByProvider = new Map();
        this._imageModelsByProvider = new Map();
        this._excludedModelsByProvider = new Map();
        this._excludedImageModelsByProvider = new Map();
        this._resolvedModelCache = new Map();
        this._listModelsCache = new Map();

        for (const provider of this.data.providers) {
            this._providersById.set(provider.id, provider);
            this._modelsByProvider.set(
                provider.id,
                new Map(provider.models.map((model) => [model.id, model])),
            );
            this._imageModelsByProvider.set(
                provider.id,
                new Map(provider.imageModels.map((model) => [model.id, model])),
            );
            this._excludedModelsByProvider.set(
                provider.id,
                new Set(provider.discovery.excludedModelIds),
            );
            this._excludedImageModelsByProvider.set(
                provider.id,
                new Set(provider.discovery.excludedImageModelIds),
            );
        }

        Object.freeze(this);
    }

    getProvider(id) {
        return this._providersById.get(id) ?? null;
    }

    normalizeId(providerId, modelId, image = false) {
        const id = String(modelId ?? '').trim();
        const provider = this._providersById.get(providerId);
        if (!provider)
            return id;
        const aliases = image ? provider.imageAliases : provider.aliases;
        if (aliases && Object.hasOwn(aliases, id))
            return aliases[id];
        const modelMap = (image ? this._imageModelsByProvider : this._modelsByProvider).get(providerId);
        return modelMap?.get(id)?.replacementId ?? id;
    }

    isSupported(providerId, modelId, { image = false, custom = false } = {}) {
        const provider = this._providersById.get(providerId);
        if (!provider)
            return true;
        const id = this.normalizeId(providerId, modelId, image);
        const excluded = (image ? this._excludedImageModelsByProvider : this._excludedModelsByProvider).get(providerId);
        const modelMap = (image ? this._imageModelsByProvider : this._modelsByProvider).get(providerId);
        const model = modelMap?.get(id);
        if (excluded?.has(id) || model?.status === 'retired')
            return false;
        return custom || provider.discovery[image ? 'image' : 'chat'] === 'open'
            || Boolean(model);
    }

    getModel(providerId, modelId, image = false) {
        const provider = this._providersById.get(providerId);
        if (!provider)
            return null;
        const id = this.normalizeId(providerId, modelId, image);
        const cacheKey = `${providerId}\u0000${image ? '1' : '0'}\u0000${id}`;
        const cached = this._resolvedModelCache.get(cacheKey);
        if (cached !== undefined)
            return cached;

        const modelMap = (image ? this._imageModelsByProvider : this._modelsByProvider).get(providerId);
        const model = modelMap?.get(id);
        const resolved = (!model || model.status === 'retired')
            ? null
            : deepFreeze(mergeMetadata(image ? provider.imageModelDefaults : provider.modelDefaults, model));
        this._resolvedModelCache.set(cacheKey, resolved);
        return resolved;
    }

    listModels(providerId, image = false) {
        const cacheKey = `${providerId}\u0000${image ? '1' : '0'}`;
        const cached = this._listModelsCache.get(cacheKey);
        if (cached !== undefined)
            return [...cached];

        const provider = this._providersById.get(providerId);
        const list = ((image ? provider?.imageModels : provider?.models) ?? [])
            .filter((model) => model.status !== 'retired')
            .map((model) => this.getModel(providerId, model.id, image));
        this._listModelsCache.set(cacheKey, list);
        return [...list];
    }

    providerDefaults(providerId) {
        const provider = this._providersById.get(providerId);
        if (!provider)
            return {};
        return {
            ...clone(provider.modelDefaults),
            defaultModelId: provider.defaultModelId,
            defaultImageModelId: provider.defaultImageModelId ?? '',
            models: this.listModels(providerId).map(clone),
            imageModels: this.listModels(providerId, true).map(clone),
        };
    }
}
