import Gtk from 'gi://Gtk?version=4.0';

import { ConversationManager } from '../src/chat/conversation.js';
import {
    ConversationSidebar,
    conversationListSplices,
} from '../src/chat/conversationSidebar.js';

const insertedConversationSplices = conversationListSplices(
    ['chat-1', 'chat-2'],
    ['chat-new', 'chat-1', 'chat-2'],
);
const changedConversationSplices = conversationListSplices(
    ['chat-1', 'chat-2'],
    ['chat-1', 'chat-2'],
    new Set(['chat-2']),
);

if (insertedConversationSplices.length !== 1
    || insertedConversationSplices[0].position !== 0
    || insertedConversationSplices[0].removedCount !== 0
    || insertedConversationSplices[0].additions.join(',') !== 'chat-new'
    || changedConversationSplices.length !== 1
    || changedConversationSplices[0].position !== 1
    || changedConversationSplices[0].removedCount !== 1
    || changedConversationSplices[0].additions[0] !== 'chat-2') {
    throw new Error('Conversation sidebar refreshes did not produce minimal list-model splices');
}

if (Gtk.init_check()) {
    const conversations = new ConversationManager({
        providerId: 'test-provider',
        modelId: 'test-model',
    });
    const sidebar = new ConversationSidebar({
        conversations,
        onNewChat: () => conversations.createConversation({ title: 'Second chat' }),
        onSelectConversation: id => conversations.selectConversation(id),
    });
    sidebar.refresh();
    if (sidebar.resultsStack.get_visible_child_name() !== 'empty'
        || sidebar.emptyState.get_title() !== 'No chats yet') {
        throw new Error('Empty chat list did not show the chat placeholder');
    }

    const first = conversations.createConversation({ title: 'First chat' });
    sidebar.newChatButton.emit('clicked');
    sidebar.refresh();
    if (sidebar.listModel.get_n_items() !== 2
        || sidebar.selectionModel.get_selected_item()?.get_string() !== conversations.activeConversation.id) {
        throw new Error('New chat was not selected in the sidebar');
    }

    sidebar.selectionModel.set_selected(1);
    sidebar.search.set_text('missing');
    sidebar.refresh();
    if (sidebar.emptyState.get_title() !== 'No matching chats'
        || conversations.activeConversation.id !== first.id) {
        throw new Error('Searching changed the active chat or showed the wrong placeholder');
    }

    sidebar.search.set_text('first');
    sidebar.refresh();
    if (sidebar.resultsStack.get_visible_child_name() !== 'list'
        || sidebar.listModel.get_n_items() !== 1
        || sidebar.selectionModel.get_selected_item()?.get_string() !== first.id) {
        throw new Error('Chat search did not restore the selected result');
    }
    sidebar.dispose();
}

print('Cusco conversation sidebar smoke passed');
