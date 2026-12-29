import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { User } from "@chatapp/common-types";
import { useAuth } from "../features/auth/hooks/useAuth";
import { useChat, type FailedSend } from "../features/chat/hooks/useChat";
import type { ChatRoom, Message } from "../features/chat/types";
import { SideBar } from "../components/organisms/SideBar";
import { Header } from "../components/organisms/Header";
import { GroupSettingsModal } from "../components/organisms/GroupSettingsModal";
import { MessageSearchPanel } from "../components/organisms/MessageSearchPanel";
import { ChatBubble } from "../components/molecules/ChatBubble";
import { MessageInput } from "../components/molecules/MessageInput";
import { useNotifications } from "../features/chat/hooks/useNotifications";

const CHAT_BG_STYLE = {
    backgroundImage:
        'url("https://user-images.githubusercontent.com/11719160/194953107-1e3f6e66-3f5d-4f5d-9552-1e3b4f1a5f65.png")',
    backgroundBlendMode: "overlay" as const,
};

interface MessageTimelineProps {
    messages: Message[];
    isLoading: boolean;
    user: User;
    room: ChatRoom;
    onToggleReaction: (messageId: string, emoji: string, userId: number) => Promise<boolean>;
    onEditMessage: (messageId: string, content: string) => Promise<boolean>;
    onDeleteMessage: (messageId: string) => void;
}

const MessageTimeline = ({
    messages, isLoading, user, room, onToggleReaction, onEditMessage, onDeleteMessage,
}: MessageTimelineProps) => (
    <div className="flex-1 overflow-y-auto p-4 sm:p-10 bg-[#e4dcdc]" style={CHAT_BG_STYLE}>
        {isLoading && messages.length === 0 ? (
            <div className="flex justify-center mt-10">
                <span className="text-gray-500 text-sm">Loading messages...</span>
            </div>
        ) : (
            Array.isArray(messages) && messages.map((msg) => {
                const isMe = String(msg.senderId) === String(user.id);
                const timestamp = msg.createdAt
                    ? new Date(msg.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
                    : "";
                return (
                    <ChatBubble
                        key={msg.id || msg.createdAt}
                        message={msg.content}
                        timestamp={timestamp}
                        isMe={isMe}
                        senderName={!isMe ? room.name : undefined}
                        avatarUrl={!isMe ? room.avatarUrl : undefined}
                        status={isMe || msg.status === "deleted" ? msg.status : undefined}
                        currentUserId={Number(user.id)}
                        reactions={msg.reactions}
                        onToggleReaction={(emoji) => void onToggleReaction(msg.id, emoji, Number(user.id))}
                        onEdit={isMe && !msg.fileUrl ? (content) => onEditMessage(msg.id, content) : undefined}
                        onDelete={isMe ? () => onDeleteMessage(msg.id) : undefined}
                    />
                );
            })
        )}
        {!isLoading && messages.length === 0 && (
            <div className="flex justify-center mt-10">
                <span className="bg-[#fff5c4] text-gray-800 text-xs px-3 py-1 rounded shadow-sm">No messages yet.</span>
            </div>
        )}
    </div>
);

const TypingIndicator = ({ typingUsers }: { typingUsers: Map<number, string> }) => {
    if (typingUsers.size === 0) return null;
    return (
        <div className="px-4 py-2 flex items-center gap-2">
            <div className="flex gap-1">
                {["0ms", "150ms", "300ms"].map((delay) => (
                    <span key={delay} className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: delay }} />
                ))}
            </div>
            <span className="text-gray-500 text-sm">{Array.from(typingUsers.values()).join(", ")} typing...</span>
        </div>
    );
};

interface FailedSendListProps {
    failedSends: FailedSend[];
    onRetry: (clientMessageId: string) => void;
    onDismiss: (clientMessageId: string) => void;
}

const FailedSendList = ({ failedSends, onRetry, onDismiss }: FailedSendListProps) => {
    if (failedSends.length === 0) return null;
    return (
        <ul role="alert" className="border-t border-red-100 bg-red-50 text-sm">
            {failedSends.map((failed) => (
                <li key={failed.clientMessageId} className="flex items-center gap-3 px-4 py-2">
                    <div className="min-w-0 flex-1">
                        <p className="truncate text-gray-800">{failed.content}</p>
                        <p className="text-red-600">{failed.error}</p>
                    </div>
                    {failed.retryable && (
                        <button type="button" onClick={() => onRetry(failed.clientMessageId)} className="font-medium text-red-700 hover:underline">
                            Send again
                        </button>
                    )}
                    <button type="button" onClick={() => onDismiss(failed.clientMessageId)} className="text-gray-500 hover:underline">
                        Discard
                    </button>
                </li>
            ))}
        </ul>
    );
};

const EmptyChatPlaceholder = () => (
    <div className="flex-1 flex flex-col items-center justify-center bg-[#f0f2f5] text-center border-l border-gray-200">
        <div className="max-w-md space-y-6 flex flex-col items-center">
            <div className="w-[300px] h-[200px] mb-8 relative">
                <div className="absolute inset-0 bg-[url('https://statis.whatsapp.net/5.2201.6/whatsapp/web/assets/1d7fcb7fb4d8bb6f5d28b2e5d6f2f2a3.png')] bg-contain bg-center bg-no-repeat opacity-40" />
            </div>
            <h2 className="text-3xl font-light text-gray-600">ChatApp Web</h2>
            <p className="text-sm text-gray-500">Send and receive messages without keeping your phone online.</p>
        </div>
        <div className="fixed bottom-0 w-full bg-[#25D366] h-1.5 top-0 left-0 hidden" />
    </div>
);

interface ActiveRoomPaneProps {
    room: ChatRoom;
    user: User;
    chat: ReturnType<typeof useChat>;
    isSearchOpen: boolean;
    isSettingsOpen: boolean;
    onToggleSearch: () => void;
    onCloseSearch: () => void;
    onOpenSettings: () => void;
    onCloseSettings: () => void;
    onLeftRoom: () => void;
    onDeleteMessage: (messageId: string) => void;
}

const ActiveRoomPane = ({
    room, user, chat, isSearchOpen, isSettingsOpen,
    onToggleSearch, onCloseSearch, onOpenSettings, onCloseSettings, onLeftRoom, onDeleteMessage,
}: ActiveRoomPaneProps) => (
    <>
        {/* Keys reset per-room state; siblings need different ones. */}
        <Header
            room={room}
            onToggleSearch={onToggleSearch}
            onOpenSettings={room.isGroupChat ? onOpenSettings : undefined}
        />
        {isSearchOpen && (
            <MessageSearchPanel key={`search-${room.id}`} roomId={room.id} onClose={onCloseSearch} />
        )}
        {isSettingsOpen && (
            <GroupSettingsModal
                key={`settings-${room.id}`}
                room={room}
                currentUser={user}
                onClose={onCloseSettings}
                onRoomChanged={chat.refreshRooms}
                onLeft={onLeftRoom}
            />
        )}
        <MessageTimeline
            messages={chat.messages}
            isLoading={chat.isLoading}
            user={user}
            room={room}
            onToggleReaction={chat.toggleReaction}
            onEditMessage={chat.editMessage}
            onDeleteMessage={onDeleteMessage}
        />
        <TypingIndicator typingUsers={chat.typingUsers} />
        {chat.actionError && (
            <p role="alert" className="border-t border-red-100 bg-red-50 px-4 py-2 text-sm text-red-600">
                {chat.actionError}
            </p>
        )}
        <FailedSendList
            failedSends={chat.failedSends}
            onRetry={chat.retryFailedSend}
            onDismiss={chat.dismissFailedSend}
        />
        <MessageInput
            key={`input-${room.id}`}
            onSendMessage={chat.sendMessage}
            onTyping={chat.sendTyping}
            placeholder="Type a message"
        />
    </>
);

const DashboardPage = () => {
    const navigate = useNavigate();
    const { user, logout, isLoading: isAuthLoading } = useAuth();
    const chat = useChat();
    const [isSearchOpen, setIsSearchOpen] = useState(false);
    const [isSettingsOpen, setIsSettingsOpen] = useState(false);

    useNotifications(chat.activeRoomId);

    useEffect(() => {
        if (!isAuthLoading && !user) navigate("/login");
    }, [user, isAuthLoading, navigate]);

    if (isAuthLoading) {
        return (
            <div className="flex h-screen items-center justify-center bg-gray-100">
                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600" />
            </div>
        );
    }
    if (!user) return null;

    const selectedRoom = chat.rooms.find((room) => room.id === chat.activeRoomId) || null;
    const handleSelectRoom = (roomId: string) => {
        setIsSearchOpen(false);
        setIsSettingsOpen(false);
        chat.selectRoom(roomId);
    };
    const handleDeleteMessage = (messageId: string) => {
        if (confirm("Delete this message for everyone?")) void chat.deleteMessage(messageId);
    };
    const handleLeftRoom = () => {
        setIsSettingsOpen(false);
        chat.closeRoom();
    };

    return (
        <div className="flex h-screen bg-white overflow-hidden">
            <SideBar
                user={user}
                rooms={chat.rooms}
                activeRoomId={chat.activeRoomId}
                onSelectRoom={handleSelectRoom}
                onLogout={logout}
                onCreateRoom={chat.createRoom}
                loading={chat.isLoading}
            />
            <main className="flex-1 flex flex-col relative bg-whatsapp-chat-bg">
                {selectedRoom ? (
                    <ActiveRoomPane
                        room={selectedRoom}
                        user={user}
                        chat={chat}
                        isSearchOpen={isSearchOpen}
                        isSettingsOpen={isSettingsOpen}
                        onToggleSearch={() => setIsSearchOpen((open) => !open)}
                        onCloseSearch={() => setIsSearchOpen(false)}
                        onOpenSettings={() => setIsSettingsOpen(true)}
                        onCloseSettings={() => setIsSettingsOpen(false)}
                        onLeftRoom={handleLeftRoom}
                        onDeleteMessage={handleDeleteMessage}
                    />
                ) : (
                    <EmptyChatPlaceholder />
                )}
            </main>
        </div>
    );
};

export default DashboardPage;
