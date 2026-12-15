'use strict';

function chatgptExport(conversations) {
  return conversations.map((conversation) => {
    const sourceMessages = conversation.chat_messages || conversation.messages || [];
    const mapping = {};
    let parent = null;
    sourceMessages.forEach((message, index) => {
      const id = String(conversation.uuid || conversation.id || 'conversation') + '-' + index;
      const role = /^(human|user)$/i.test(message.sender || message.role || '') ? 'user' : 'assistant';
      mapping[id] = {
        id,
        parent,
        children: [],
        message: {
          author: { role },
          content: { content_type: 'text', parts: [String(message.text || '')] },
          create_time: message.created_at || conversation.created_at || conversation.create_time,
        },
      };
      if (parent) mapping[parent].children.push(id);
      parent = id;
    });
    return {
      id: conversation.uuid || conversation.id,
      title: conversation.name || conversation.title,
      create_time: conversation.created_at || conversation.create_time,
      update_time: conversation.updated_at || conversation.update_time,
      mapping,
      current_node: parent,
    };
  });
}

module.exports = { chatgptExport };
