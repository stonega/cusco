import { isLongTermCandidate, MAX_PROPOSAL_LENGTH } from './memory.js';

const TOOL_NAME = 'propose_memory';

export function toolsForConversation(tools, conversation) {
    return conversation?.memoryEnabled === false
        ? tools.filter(tool => tool.name !== TOOL_NAME)
        : tools;
}

// The composer and the agent can notice the same fact. Share one decision
// per stored user message, including while its dialog is still open.
export class MemoryProposals {
    constructor({ memories, conversations, review }) {
        this._memories = memories;
        this._conversations = conversations;
        this._review = review;
        this._decisions = new WeakMap();
    }

    suggest(message, conversation, cancellable = null, excerpt = null) {
        if (!conversation || this._conversations.activeConversation !== conversation
            || conversation.memoryEnabled === false || cancellable?.is_cancelled())
            return false;

        const source = conversation.messages.findLast(item => item.role === 'user');
        if (!source || source.id !== message?.id)
            return false;
        if (this._decisions.has(source))
            return this._decisions.get(source);

        const proposal = this._memories.createProposalFromMessage(source, conversation, excerpt);
        if (!proposal)
            return false;

        const decision = this._confirm(proposal, source, conversation, cancellable);
        this._decisions.set(source, decision);
        return decision;
    }

    async _confirm(proposal, source, conversation, cancellable) {
        const content = (await this._review(proposal, cancellable))?.trim();
        if (!isLongTermCandidate(content) || cancellable?.is_cancelled()
            || this._conversations.activeConversation !== conversation
            || conversation.memoryEnabled === false || !conversation.messages.includes(source))
            return false;

        return this._memories.saveProposal({ ...proposal, content });
    }

    createTool() {
        return {
            name: TOOL_NAME,
            label: 'Suggest Memory',
            description: 'Offer one stable personal fact, preference or recurring practice for the user to review. Use only their own latest words. Skip tasks, temporary states, secrets, quotations and guesses. A dismissal is final.',
            inputSchema: {
                type: 'object',
                properties: {
                    content: {
                        type: 'string',
                        description: 'One self-contained verbatim excerpt from the latest user message, in its original language.',
                        minLength: 1,
                        maxLength: MAX_PROPOSAL_LENGTH,
                    },
                },
                required: ['content'],
                additionalProperties: false,
            },
            // The tool can only present a review. Even Auto Mode must wait for Save.
            permissionPolicy: 'allow',
            concurrencySafe: true,
            run: async (input, { conversationId, cancellable } = {}) => {
                const conversation = this._conversations.activeConversation;
                if (!conversation || conversation.id !== conversationId || conversation.memoryEnabled === false)
                    return 'Memory is unavailable for this chat. Nothing was saved.';

                let args;
                try {
                    args = JSON.parse(input);
                } catch {
                    args = null;
                }
                if (typeof args?.content !== 'string' || !args.content.trim() || Object.keys(args).length !== 1)
                    throw new Error('propose_memory expects one JSON field "content" with a quote from the user.');

                const message = conversation.messages.findLast(item => item.role === 'user');
                const saved = await this.suggest(message, conversation, cancellable, args.content.trim());
                return {
                    cancelled: Boolean(cancellable?.is_cancelled()),
                    detail: saved ? 'Saved' : 'Not saved',
                    output: saved
                        ? 'The user approved a long-term memory from this message.'
                        : 'No memory was saved by this request. Continue without asking again.',
                };
            },
        };
    }
}
