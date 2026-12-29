'use client';
import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowLeft,
  CalendarClock,
  CornerUpLeft,
  Heart,
  Image as ImageIcon,
  Pencil,
  Plus,
  Send,
  Trash2,
} from 'lucide-react';
import { createConversation, deleteMessage, sendMessage } from '@/lib/actions';
import { db } from '@/lib/db';
import { type Account, type ConversationMember, id, now } from '@/lib/model';
import { useT } from '@/lib/i18n';
import { resolveMentionIds } from '@/lib/mentions';
import { Avatar, Dialog, IdentityMarks, MediaGrid, MentionInput, RichText } from './UI';
const EMPTY_MEMBERS: ConversationMember[] = [];
export function MessagesPage({
  active,
  accounts,
  alert,
  onProfile,
  initialConversationId,
}: {
  active: Account;
  accounts: Account[];
  alert: (s: string) => void;
  onProfile: (id: string) => void;
  initialConversationId?: string;
}) {
  const t = useT();
  const members =
    useLiveQuery(
      () => db.conversationMembers.where('accountId').equals(active.id).toArray(),
      [active.id],
    ) ?? EMPTY_MEMBERS;
  const conversations = useLiveQuery(() => db.conversations.toArray(), []) ?? [];
  const messages = useLiveQuery(() => db.messages.toArray(), []) ?? [];
  const allMembers = useLiveQuery(() => db.conversationMembers.toArray(), []) ?? [];
  const [selected, setSelected] = useState(''),
    [newOpen, setNewOpen] = useState(false),
    [chosen, setChosen] = useState<string[]>([]),
    [groupName, setGroupName] = useState(''),
    [query, setQuery] = useState(''),
    [text, setText] = useState(''),
    [files, setFiles] = useState<File[]>([]),
    [replyTo, setReplyTo] = useState('');
  useEffect(() => {
    if (
      initialConversationId &&
      members.some((member) => member.conversationId === initialConversationId)
    )
      setSelected(initialConversationId);
  }, [initialConversationId, members]);
  const visible = conversations
    .filter(
      (c) => members.some((m) => m.conversationId === c.id) && !c.deletedBy.includes(active.id),
    )
    .filter((c) => {
      const names = allMembers
        .filter((m) => m.conversationId === c.id)
        .map((m) => accounts.find((a) => a.id === m.accountId)?.name ?? '')
        .join(' ');
      return `${names} ${messages
        .filter((m) => m.conversationId === c.id)
        .map((m) => m.body)
        .join(' ')}`
        .toLowerCase()
        .includes(query.toLowerCase());
    })
    .sort((a, b) => b.updatedAt - a.updatedAt);
  const current = conversations.find((c) => c.id === selected);
  const currentMessages = messages
    .filter((m) => m.conversationId === selected)
    .sort((a, b) => a.createdAt - b.createdAt);
  useEffect(() => {
    if (selected)
      db.conversationMembers
        .where('[conversationId+accountId]')
        .equals([selected, active.id])
        .modify({ lastReadAt: now() });
  }, [selected, active.id, messages.length]);
  const send = async () => {
    if (!selected) return;
    try {
      await sendMessage(selected, active.id, text, files, replyTo || undefined);
      setText('');
      setFiles([]);
      setReplyTo('');
    } catch (e) {
      alert(String(e instanceof Error ? e.message : e));
    }
  };
  const title = (conversationId: string) => {
    const c = conversations.find((x) => x.id === conversationId);
    return (
      c?.name ||
      allMembers
        .filter((m) => m.conversationId === conversationId && m.accountId !== active.id)
        .map((m) => accounts.find((a) => a.id === m.accountId)?.name ?? t('削除されたアカウント'))
        .join(', ')
    );
  };
  const counterpart = (conversationId: string) => {
    const others = allMembers.filter(
      (member) => member.conversationId === conversationId && member.accountId !== active.id,
    );
    return others.length === 1
      ? accounts.find((account) => account.id === others[0].accountId)
      : undefined;
  };
  return (
    <>
      <div className="dm-layout">
        <div className={`dm-list ${selected ? 'mobile-hidden' : ''}`}>
          <div style={{ padding: 12, display: 'flex', gap: 8 }}>
            <input
              className="search"
              placeholder={t('会話を検索')}
              aria-label={t('会話を検索')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button
              className="icon-button"
              aria-label={t('新規メッセージ')}
              onClick={() => setNewOpen(true)}
            >
              <Plus />
            </button>
          </div>
          {visible.map((c) => {
            const last = messages
              .filter((m) => m.conversationId === c.id)
              .sort((a, b) => b.createdAt - a.createdAt)[0];
            const member = members.find((m) => m.conversationId === c.id);
            const unread = messages.filter(
              (m) =>
                m.conversationId === c.id &&
                m.senderId !== active.id &&
                m.createdAt > (member?.lastReadAt ?? 0),
            ).length;
            return (
              <button
                className="setting-row"
                style={{
                  width: '100%',
                  border: 0,
                  textAlign: 'left',
                  background: selected === c.id ? 'var(--hover)' : undefined,
                  color: 'var(--text)',
                }}
                key={c.id}
                onClick={() => setSelected(c.id)}
              >
                <Avatar
                  account={accounts.find(
                    (a) =>
                      a.id ===
                      allMembers.find((m) => m.conversationId === c.id && m.accountId !== active.id)
                        ?.accountId,
                  )}
                  size={45}
                />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <strong>
                    {title(c.id)}{' '}
                    <IdentityMarks account={counterpart(c.id)} onProfile={onProfile} />
                  </strong>
                  <span
                    className="muted"
                    style={{
                      display: 'block',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {last?.body ?? t('メッセージを始めましょう')}
                  </span>
                </span>
                {unread > 0 && (
                  <span
                    style={{
                      background: 'var(--accent)',
                      color: '#fff',
                      borderRadius: 20,
                      padding: '2px 7px',
                    }}
                  >
                    {unread}
                  </span>
                )}
              </button>
            );
          })}
          {!visible.length && (
            <div className="empty">
              <h2>{t('メッセージはありません')}</h2>
              <p>{t('ローカルアカウントを選んで会話を始めます。')}</p>
              <button className="primary" onClick={() => setNewOpen(true)}>
                {t('新規メッセージ')}
              </button>
            </div>
          )}
        </div>
        <div className={`dm-thread ${selected ? '' : 'mobile-hidden'}`}>
          {current ? (
            <>
              <div
                className="setting-row"
                style={{ position: 'sticky', top: 54, background: 'var(--bg)', zIndex: 5 }}
              >
                <button
                  className="icon-button mobile-menu"
                  onClick={() => setSelected('')}
                  aria-label={t('戻る')}
                >
                  <ArrowLeft />
                </button>
                <strong style={{ flex: 1 }}>
                  {title(current.id)}{' '}
                  <IdentityMarks account={counterpart(current.id)} onProfile={onProfile} />
                </strong>
                <button
                  className="outline"
                  onClick={() =>
                    db.conversations.update(current.id, {
                      mutedBy: current.mutedBy.includes(active.id)
                        ? current.mutedBy.filter((x) => x !== active.id)
                        : [...current.mutedBy, active.id],
                    })
                  }
                >
                  {t(current.mutedBy.includes(active.id) ? 'ミュート解除' : 'ミュート')}
                </button>
                <button
                  className="icon-button"
                  onClick={() => {
                    if (confirm(t('この会話を一覧から削除しますか？'))) {
                      db.conversations.update(current.id, {
                        deletedBy: [...current.deletedBy, active.id],
                      });
                      setSelected('');
                    }
                  }}
                  aria-label={t('会話を削除')}
                >
                  ×
                </button>
              </div>
              <div className="dm-messages">
                {currentMessages.map((message) => (
                  <div
                    key={message.id}
                    className={`bubble ${message.senderId === active.id ? 'mine' : ''}`}
                  >
                    <small style={{ display: 'block', opacity: 0.7 }}>
                      {accounts.find((a) => a.id === message.senderId)?.name ??
                        t('削除されたアカウント')}
                      <IdentityMarks
                        account={accounts.find((a) => a.id === message.senderId)}
                        onProfile={onProfile}
                      />
                    </small>
                    {message.replyToId && (
                      <small style={{ display: 'block', opacity: 0.7 }}>{t('返信')}</small>
                    )}
                    <RichText
                      text={message.body}
                      accounts={accounts}
                      mentionIds={message.mentionIds}
                      onProfile={onProfile}
                    />
                    <MediaGrid ids={message.mediaIds} />
                    <small style={{ display: 'block', opacity: 0.65, marginTop: 4 }}>
                      {new Date(message.createdAt).toLocaleString()}
                      {message.senderId === active.id &&
                      allMembers
                        .filter((m) => m.conversationId === selected && m.accountId !== active.id)
                        .every((m) => m.lastReadAt >= message.createdAt)
                        ? ` · ${t('既読')}`
                        : ''}
                    </small>
                    <div style={{ display: 'flex', gap: 4, marginTop: 4 }}>
                      <button
                        className="icon-button"
                        style={{ width: 25, height: 25, color: 'inherit' }}
                        onClick={() => setReplyTo(message.id)}
                        aria-label={t('返信')}
                      >
                        <CornerUpLeft />
                      </button>
                      <button
                        className="icon-button"
                        style={{ width: 25, height: 25, color: 'inherit' }}
                        onClick={async () => {
                          const existing = await db.messageReactions
                            .where('[messageId+accountId+emoji]')
                            .equals([message.id, active.id, '♥'])
                            .first();
                          if (existing) await db.messageReactions.delete(existing.id);
                          else
                            await db.messageReactions.add({
                              id: id(),
                              messageId: message.id,
                              accountId: active.id,
                              emoji: '♥',
                            });
                        }}
                        aria-label={t('リアクション')}
                      >
                        <Heart />
                      </button>
                      {message.senderId === active.id && (
                        <>
                          <button
                            className="icon-button"
                            style={{ width: 25, height: 25, color: 'inherit' }}
                            onClick={() => {
                              const body = prompt(t('メッセージを編集'), message.body);
                              if (body !== null)
                                db.messages.update(message.id, {
                                  body,
                                  mentionIds: resolveMentionIds(body, accounts, message.mentionIds),
                                  updatedAt: now(),
                                });
                            }}
                            aria-label={t('編集')}
                          >
                            <Pencil />
                          </button>
                          <button
                            className="icon-button"
                            style={{ width: 25, height: 25, color: 'inherit' }}
                            onClick={() => {
                              if (confirm(t('メッセージを削除しますか？')))
                                void deleteMessage(message.id, active.id);
                            }}
                            aria-label={t('削除')}
                          >
                            <Trash2 />
                          </button>
                          <button
                            className="icon-button"
                            style={{ width: 25, height: 25, color: 'inherit' }}
                            onClick={() => {
                              const value = prompt(
                                t('日時 (YYYY-MM-DDTHH:MM)'),
                                new Date(message.createdAt).toISOString().slice(0, 16),
                              );
                              if (value)
                                db.messages.update(message.id, {
                                  createdAt: new Date(value).getTime(),
                                });
                            }}
                            aria-label={t('日時を変更')}
                          >
                            <CalendarClock />
                          </button>
                        </>
                      )}
                    </div>
                    <MessageReactions messageId={message.id} />
                  </div>
                ))}
              </div>
              {replyTo && (
                <div className="help" style={{ padding: '0 15px' }}>
                  {t('メッセージに返信中')}{' '}
                  <button onClick={() => setReplyTo('')}>{t('解除')}</button>
                </div>
              )}
              {files.length > 0 && (
                <div className="help" style={{ padding: '6px 12px' }}>
                  {files.map((file) => file.name).join('、')}{' '}
                  <button onClick={() => setFiles([])}>{t('削除')}</button>
                </div>
              )}
              <div className="dm-compose">
                <label className="icon-button" aria-label={t('メディアを添付')}>
                  <ImageIcon />
                  <input
                    type="file"
                    accept="image/*,video/mp4,video/webm"
                    hidden
                    onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
                  />
                </label>
                <MentionInput
                  value={text}
                  onChange={setText}
                  placeholder={t('メッセージを入力')}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void send();
                  }}
                />
                <button
                  className="icon-button accent"
                  aria-label={t('送信')}
                  onClick={send}
                  disabled={!text.trim() && !files.length}
                >
                  <Send />
                </button>
              </div>
            </>
          ) : (
            <div className="empty">
              <h2>{t('メッセージを選択')}</h2>
              <p>{t('会話の一覧から選ぶか、新しい会話を始めます。')}</p>
            </div>
          )}
        </div>
      </div>
      {newOpen && (
        <Dialog title={t('新規メッセージ')} onClose={() => setNewOpen(false)}>
          <div className="field">
            <label>{t('参加者')}</label>
            {accounts
              .filter((a) => a.id !== active.id)
              .map((a) => (
                <label key={a.id} className="menu-item">
                  <input
                    type="checkbox"
                    checked={chosen.includes(a.id)}
                    onChange={(e) =>
                      setChosen(
                        e.target.checked ? [...chosen, a.id] : chosen.filter((x) => x !== a.id),
                      )
                    }
                  />
                  <Avatar account={a} size={30} />
                  <span>
                    {a.name} <IdentityMarks account={a} onProfile={onProfile} />
                  </span>
                </label>
              ))}
          </div>
          {chosen.length > 1 && (
            <div className="field">
              <label>{t('グループ名')}</label>
              <input value={groupName} onChange={(e) => setGroupName(e.target.value)} />
            </div>
          )}
          <button
            className="primary"
            disabled={!chosen.length}
            onClick={async () => {
              const conversationId = await createConversation([active.id, ...chosen], groupName);
              setSelected(conversationId);
              setNewOpen(false);
              setChosen([]);
              setGroupName('');
            }}
          >
            {t('会話を始める')}
          </button>
        </Dialog>
      )}
    </>
  );
}
function MessageReactions({ messageId }: { messageId: string }) {
  const reactions =
    useLiveQuery(
      () => db.messageReactions.where('messageId').equals(messageId).toArray(),
      [messageId],
    ) ?? [];
  return reactions.length ? (
    <small style={{ display: 'block', marginTop: 3 }}>♥ {reactions.length}</small>
  ) : null;
}
