'use strict';

// Fixes of the archive round that live inside the big api modules: the conversation index typo
// (A-14).

jest.mock('arangojs', () => {
  const collections = {};
  const db = {
    useDatabase: jest.fn(),
    useBasicAuth: jest.fn(),
    query: jest.fn(),
    collection: jest.fn((name) => {
      if (!collections[name]) {
        collections[name] = {
          lookupByKeys: jest.fn(),
          byExample: jest.fn(),
          save: jest.fn(),
          update: jest.fn(),
          removeByKeys: jest.fn()
        };
      }
      return collections[name];
    }),
    __collections: collections
  };
  return jest.fn(() => db);
});

const base_funcs = require('../../../api/base_funcs');
const node_funcs = require('../../../api/node_funcs');

const collections = base_funcs.db.__collections;

const conversationsOf = () => [
  { conversation_id: 'c0', comments: [{ comment_id: 'm0', user_name: 'amy', content: 'first' }] },
  { conversation_id: 'c1', comments: [{ comment_id: 'm1', user_name: 'amy', content: 'one' }, { comment_id: 'm2', user_name: 'bob', content: 'two' }] },
  { conversation_id: 'c2', comments: [] }
];

const arrange = (conversations) => {
  collections.element.lookupByKeys.mockResolvedValue([{ elem_id: 'e1', conversations }]);
  collections.element.update.mockImplementation(async (id, input) => ({ new: { elem_id: id, ...input } }));
};

beforeEach(() => {
  collections.element.update.mockReset();
  collections.venueGroup.save.mockReset();
  collections.venueGroup.update.mockReset();
  collections.venueGroup.lookupByKeys.mockReset();
});

describe('deleteConversation (A-14)', () => {
  test('removes the requested conversation, not the first one', async () => {
    const conversations = conversationsOf();
    arrange(conversations);
    const removed = await base_funcs.deleteConversation('EXECUTION', 'x1', 'e1', 'c1');
    expect(removed.conversation_id).toBe('c1');
    const [, update] = collections.element.update.mock.calls[0];
    expect(update.conversations.map((c) => c.conversation_id)).toEqual(['c0', 'c2']);
  });

  test('the last conversation too', async () => {
    arrange(conversationsOf());
    await base_funcs.deleteConversation('EXECUTION', 'x1', 'e1', 'c2');
    const [, update] = collections.element.update.mock.calls[0];
    expect(update.conversations.map((c) => c.conversation_id)).toEqual(['c0', 'c1']);
  });

  test('a conversation that does not exist names the element in the error', async () => {
    arrange(conversationsOf());
    await expect(base_funcs.deleteConversation('EXECUTION', 'x1', 'e1', 'nope')).rejects.toThrow('conversation was not found. elem_id: e1 conversation_id: nope');
  });

  test('a database error is rejected', async () => {
    arrange(conversationsOf());
    collections.element.update.mockRejectedValue(new Error('boom'));
    await expect(base_funcs.deleteConversation('EXECUTION', 'x1', 'e1', 'c1')).rejects.toContain('Failed to update element in DB');
  });
});
