'use client';

import React, { useState, useEffect, useRef } from 'react';
import { confirmDialog, alertDialog } from '@/components/ui/AppDialog';
import { useRouter } from 'next/navigation';
import { useAuth, User } from '@/lib/auth-context';
import { apiClient } from '@/lib/api-client';
import ColorPicker from '@/components/ui/ColorPicker';
import CustomSelect from '@/components/ui/CustomSelect';
import {
  X,
  User as UserIcon,
  Shield,
  Mail,
  Phone,
  Globe,
  Clock,
  Key,
  Camera,
  Upload,
  ImageIcon,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Loader2,
  LayoutGrid,
  Layers,
  Check,
  CheckCheck,
  XCircle,
  Calendar,
  Sparkles,
  ExternalLink,
  Bell,
  UserPlus,
  UserX,
  AtSign,
  MessageSquare,
  AlarmClock,
} from 'lucide-react';

interface ProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: 'profile' | 'security' | 'invitations' | 'notifications';
}

const GoogleIcon = ({ className = 'w-5 h-5' }: { className?: string }) => (
  <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
    />
    <path
      fill="#FBBC05"
      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
    />
  </svg>
);

const PRESET_AVATARS = [
  'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80',
  'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150&auto=format&fit=crop&q=80',
  'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=150&auto=format&fit=crop&q=80',
  'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=150&auto=format&fit=crop&q=80',
  'https://images.unsplash.com/photo-1517841905240-472988babdf9?w=150&auto=format&fit=crop&q=80',
];

export default function ProfileModal({
  isOpen,
  onClose,
  initialTab = 'profile',
}: ProfileModalProps) {
  const router = useRouter();
  const { user, updateUser, refreshUser } = useAuth();
  const [activeTab, setActiveTab] = useState<'profile' | 'security' | 'invitations' | 'notifications'>(initialTab);

  // Profile Form State
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState('');
  const [coverImage, setCoverImage] = useState('');
  const [bio, setBio] = useState('');
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [isUploadingCover, setIsUploadingCover] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);
  const [phone, setPhone] = useState('');
  const [timezone, setTimezone] = useState('Asia/Ho_Chi_Minh');
  const [language, setLanguage] = useState('vi');

  // Security Form State
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Invitations State
  const [invitations, setInvitations] = useState<{
    workspaceInvites: any[];
    boardInvites: any[];
  }>({ workspaceInvites: [], boardInvites: [] });
  const [loadingInvites, setLoadingInvites] = useState(false);
  const [processingToken, setProcessingToken] = useState<string | null>(null);

  // Notification Preferences State
  const [notifPreferences, setNotifPreferences] = useState({
    invitations: true,
    removals: true,
    assignments: true,
    mentions: true,
    due_reminders: true,
    comments: true,
  });
  const [loadingNotifPrefs, setLoadingNotifPrefs] = useState(false);
  const [isSavingNotifPrefs, setIsSavingNotifPrefs] = useState(false);

  // UI Feedback
  const [isSaving, setIsSaving] = useState(false);
  const [isChangingPass, setIsChangingPass] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (initialTab) setActiveTab(initialTab);
  }, [initialTab, isOpen]);

  useEffect(() => {
    if (user) {
      setName(user.name || '');
      setAvatar(user.avatar || '');
      setCoverImage(user.cover_image || '');
      setBio(user.bio || '');
      setPhone(user.phone || '');
      setTimezone(user.timezone || 'Asia/Ho_Chi_Minh');
      setLanguage(user.language || 'vi');
    }
  }, [user, isOpen]);

  // Fetch pending invitations when tab is active or modal opens
  const fetchInvitations = async () => {
    setLoadingInvites(true);
    try {
      const res = await apiClient<any>('/users/invitations');
      if (res.success && res.data) {
        setInvitations({
          workspaceInvites: res.data.workspaceInvites || [],
          boardInvites: res.data.boardInvites || [],
        });
      }
    } catch {
      // ignore
    } finally {
      setLoadingInvites(false);
    }
  };

  // Fetch notification preferences when tab is active or modal opens
  const fetchNotificationPreferences = async () => {
    setLoadingNotifPrefs(true);
    try {
      const res = await apiClient<any>('/users/notification-preferences');
      if (res.success && res.data) {
        setNotifPreferences((prev) => ({
          ...prev,
          ...res.data,
        }));
      }
    } catch {
      // ignore
    } finally {
      setLoadingNotifPrefs(false);
    }
  };

  const handleSaveNotifPreferences = async () => {
    setIsSavingNotifPrefs(true);
    setStatusMessage(null);
    try {
      const res = await apiClient<any>('/users/notification-preferences', {
        method: 'PATCH',
        data: notifPreferences,
      });
      if (res.success) {
        setStatusMessage({ type: 'success', text: 'Đã lưu cài đặt tùy chọn thông báo thành công!' });
      } else {
        setStatusMessage({ type: 'error', text: res.message || 'Không thể lưu cài đặt thông báo' });
      }
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err.message || 'Lỗi khi lưu cài đặt thông báo' });
    } finally {
      setIsSavingNotifPrefs(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchInvitations();
      fetchNotificationPreferences();
    }
  }, [isOpen]);

  if (!isOpen || !user) return null;

  const totalInvites =
    (invitations.workspaceInvites?.length || 0) + (invitations.boardInvites?.length || 0);

  // Upload Avatar từ thiết bị
  const handleUploadAvatar = async (file: File) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setStatusMessage({ type: 'error', text: 'Vui lòng chọn tệp hình ảnh hợp lệ (PNG, JPG, WEBP)' });
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setStatusMessage({ type: 'error', text: 'Dung lượng ảnh đại diện không được vượt quá 5MB' });
      return;
    }

    const previousAvatar = avatar;
    setIsUploadingAvatar(true);
    setStatusMessage(null);

    const objectUrl = URL.createObjectURL(file);
    setAvatar(objectUrl);

    try {
      const formData = new FormData();
      formData.append('file', file);

      const res = await apiClient<{ url: string }>('/users/upload-avatar', {
        method: 'POST',
        data: formData,
      });

      if (res.success && res.data?.url) {
        setAvatar(res.data.url);
        updateUser({ avatar: res.data.url });
        setStatusMessage({ type: 'success', text: 'Tải ảnh đại diện lên thành công!' });
      } else {
        setAvatar(previousAvatar);
        setStatusMessage({ type: 'error', text: res.message || 'Không thể tải ảnh đại diện lên' });
      }
    } catch (err: any) {
      setAvatar(previousAvatar);
      setStatusMessage({ type: 'error', text: err?.message || 'Lỗi khi tải ảnh đại diện lên máy chủ' });
    } finally {
      URL.revokeObjectURL(objectUrl);
      setIsUploadingAvatar(false);
    }
  };

  // Upload Cover Image từ thiết bị
  const handleUploadCover = async (file: File) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setStatusMessage({ type: 'error', text: 'Vui lòng chọn tệp hình ảnh hợp lệ (PNG, JPG, WEBP)' });
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setStatusMessage({ type: 'error', text: 'Dung lượng ảnh bìa không được vượt quá 15MB' });
      return;
    }

    const previousCover = coverImage;
    setIsUploadingCover(true);
    setStatusMessage(null);

    const objectUrl = URL.createObjectURL(file);
    setCoverImage(objectUrl);

    try {
      const formData = new FormData();
      formData.append('file', file);

      const res = await apiClient<{ url: string }>('/users/upload-cover', {
        method: 'POST',
        data: formData,
      });

      if (res.success && res.data?.url) {
        setCoverImage(res.data.url);
        updateUser({ cover_image: res.data.url });
        setStatusMessage({ type: 'success', text: 'Tải ảnh bìa lên thành công!' });
      } else {
        setCoverImage(previousCover);
        setStatusMessage({ type: 'error', text: res.message || 'Không thể tải ảnh bìa lên' });
      }
    } catch (err: any) {
      setCoverImage(previousCover);
      setStatusMessage({ type: 'error', text: err?.message || 'Lỗi khi tải ảnh bìa lên máy chủ' });
    } finally {
      URL.revokeObjectURL(objectUrl);
      setIsUploadingCover(false);
    }
  };

  // Save profile handler
  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setStatusMessage({ type: 'error', text: 'Tên người dùng không được để trống' });
      return;
    }

    setIsSaving(true);
    setStatusMessage(null);

    try {
      const res = await apiClient<User>('/users/profile', {
        method: 'PATCH',
        data: {
          name: name.trim(),
          avatar: avatar.trim() || null,
          cover_image: coverImage.trim() || null,
          bio: bio.trim(),
          phone: phone.trim(),
          timezone,
          language,
        },
      });

      if (res.success && res.data) {
        updateUser(res.data);
        setStatusMessage({ type: 'success', text: 'Cập nhật thông tin cá nhân thành công!' });
      }
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err.message || 'Không thể cập nhật hồ sơ, vui lòng thử lại',
      });
    } finally {
      setIsSaving(false);
    }
  };

  // Change password handler
  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (user?.has_password === false) return;
    setStatusMessage(null);

    if (newPassword.length < 6) {
      setStatusMessage({ type: 'error', text: 'Mật khẩu mới phải có tối thiểu 6 ký tự' });
      return;
    }

    if (newPassword !== confirmPassword) {
      setStatusMessage({ type: 'error', text: 'Xác nhận mật khẩu mới không khớp' });
      return;
    }

    setIsChangingPass(true);

    try {
      const res = await apiClient('/users/change-password', {
        method: 'POST',
        data: {
          currentPassword,
          newPassword,
        },
      });

      if (res.success) {
        setStatusMessage({ type: 'success', text: 'Đổi mật khẩu thành công!' });
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
      }
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err.message || 'Đổi mật khẩu thất bại. Vui lòng kiểm tra lại mật khẩu hiện tại.',
      });
    } finally {
      setIsChangingPass(false);
    }
  };

  // Accept workspace invite
  const handleAcceptWorkspace = async (token: string, workspaceId: string) => {
    setProcessingToken(token);
    try {
      const res = await apiClient<any>(`/workspaces/invites/${token}/accept`, {
        method: 'POST',
      });
      if (res.success) {
        // Loại bỏ ngay lập tức để cập nhật UI & badge tức thì
        setInvitations((prev) => ({
          ...prev,
          workspaceInvites: prev.workspaceInvites.filter((inv) => inv.token !== token),
        }));

        // Phát sự kiện làm mới danh sách workspace toàn cục
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('workspace-list-updated'));
          window.dispatchEvent(new CustomEvent('workspaces-changed'));
          window.dispatchEvent(new CustomEvent('planify:refresh-workspaces'));
        }

        fetchInvitations();
        onClose();
        const targetWsId = res.data?.workspaceId || workspaceId;
        if (targetWsId) {
          router.push(`/workspaces/${targetWsId}`);
        }
      }
    } catch (err: any) {
      void alertDialog({ message: err.message || 'Không thể chấp nhận lời mời', variant: 'error' });
    } finally {
      setProcessingToken(null);
    }
  };

  // Reject workspace invite
  const handleRejectWorkspace = async (token: string) => {
    if (!(await confirmDialog({ title: 'Từ chối lời mời', message: 'Bạn có chắc chắn muốn từ chối lời mời này?', variant: 'danger', confirmText: 'Từ chối' }))) return;
    setProcessingToken(token);
    try {
      const res = await apiClient<any>(`/workspaces/invites/${token}/reject`, {
        method: 'POST',
      });
      if (res.success) {
        setInvitations((prev) => ({
          ...prev,
          workspaceInvites: prev.workspaceInvites.filter((inv) => inv.token !== token),
        }));
        fetchInvitations();
      }
    } catch (err: any) {
      void alertDialog({ message: err.message || 'Không thể từ chối lời mời', variant: 'error' });
    } finally {
      setProcessingToken(null);
    }
  };

  // Accept board invite
  const handleAcceptBoard = async (token: string, boardId: string) => {
    setProcessingToken(token);
    try {
      const res = await apiClient<any>(`/boards/invites/${token}/accept`, {
        method: 'POST',
      });
      if (res.success) {
        fetchInvitations();
        onClose();
        router.push(`/boards/${boardId}`);
      }
    } catch (err: any) {
      void alertDialog({ message: err.message || 'Không thể chấp nhận lời mời', variant: 'error' });
    } finally {
      setProcessingToken(null);
    }
  };

  // Reject board invite
  const handleRejectBoard = async (token: string) => {
    if (!(await confirmDialog({ title: 'Từ chối lời mời', message: 'Bạn có chắc chắn muốn từ chối lời mời vào Board này?', variant: 'danger', confirmText: 'Từ chối' }))) return;
    setProcessingToken(token);
    try {
      const res = await apiClient<any>(`/boards/invites/${token}/reject`, {
        method: 'POST',
      });
      if (res.success) {
        fetchInvitations();
      }
    } catch (err: any) {
      void alertDialog({ message: err.message || 'Không thể từ chối lời mời', variant: 'error' });
    } finally {
      setProcessingToken(null);
    }
  };

  return (
    <div className="fixed inset-0 z-70 flex items-center justify-center p-4 bg-slate-900/40 dark:bg-slate-950/70 backdrop-blur-xs animate-fade-in">
      <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg shadow-xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-white dark:bg-slate-900">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-md bg-[#f28d8d] flex items-center justify-center text-white shadow-2xs">
              <UserIcon className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">Cài đặt tài khoản & Hồ sơ</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">Quản lý thông tin cá nhân, bảo mật và lời mời</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="flex flex-wrap px-6 pt-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 gap-1.5">
          <button
            onClick={() => {
              setActiveTab('profile');
              setStatusMessage(null);
            }}
            className={`px-3.5 py-2 text-xs font-semibold rounded-t-md transition-all cursor-pointer flex items-center gap-1.5 border-b-2 ${
              activeTab === 'profile'
                ? 'border-[#f28d8d] text-[#d86969] dark:text-[#f28d8d] bg-white dark:bg-slate-900 font-bold'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <UserIcon className="w-3.5 h-3.5" />
            <span>Thông tin cá nhân</span>
          </button>

          <button
            onClick={() => {
              setActiveTab('security');
              setStatusMessage(null);
            }}
            className={`px-3.5 py-2 text-xs font-semibold rounded-t-md transition-all cursor-pointer flex items-center gap-1.5 border-b-2 ${
              activeTab === 'security'
                ? 'border-[#f28d8d] text-[#d86969] dark:text-[#f28d8d] bg-white dark:bg-slate-900 font-bold'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Shield className="w-3.5 h-3.5" />
            <span>{user?.has_password === false ? 'Bảo mật tài khoản' : 'Bảo mật & Mật khẩu'}</span>
          </button>

          <button
            onClick={() => {
              setActiveTab('invitations');
              setStatusMessage(null);
              fetchInvitations();
            }}
            className={`px-3.5 py-2 text-xs font-semibold rounded-t-md transition-all cursor-pointer flex items-center gap-1.5 border-b-2 relative ${
              activeTab === 'invitations'
                ? 'border-[#f28d8d] text-[#d86969] dark:text-[#f28d8d] bg-white dark:bg-slate-900 font-bold'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Mail className="w-3.5 h-3.5" />
            <span>Lời mời</span>
            {totalInvites > 0 && (
              <span className="px-1.5 py-0.2 rounded-xs bg-rose-600 text-white text-[10px] font-bold leading-none">
                {totalInvites}
              </span>
            )}
          </button>

          <button
            onClick={() => {
              setActiveTab('notifications');
              setStatusMessage(null);
              fetchNotificationPreferences();
            }}
            className={`px-3.5 py-2 text-xs font-semibold rounded-t-md transition-all cursor-pointer flex items-center gap-1.5 border-b-2 relative ${
              activeTab === 'notifications'
                ? 'border-[#f28d8d] text-[#d86969] dark:text-[#f28d8d] bg-white dark:bg-slate-900 font-bold'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Bell className="w-3.5 h-3.5" />
            <span>Cài đặt Thông báo</span>
          </button>
        </div>

        {/* Content Body */}
        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {statusMessage && (
            <div
              className={`p-3 rounded-md border text-xs font-medium flex items-center gap-2 animate-fade-in ${
                statusMessage.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                  : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
              }`}
            >
              {statusMessage.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
              )}
              <span>{statusMessage.text}</span>
            </div>
          )}

          {/* TAB 1: PROFILE */}
          {activeTab === 'profile' && (
            <form onSubmit={handleSaveProfile} className="space-y-4">
              {/* Avatar Selector */}
              <div>
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) handleUploadAvatar(file);
                  }}
                />
                <input
                  ref={coverInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) handleUploadCover(file);
                  }}
                />
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-2">
                  Ảnh đại diện (Avatar)
                </label>
                <div className="flex flex-wrap items-center gap-4">
                  <div className="w-14 h-14 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 overflow-hidden flex items-center justify-center shrink-0 relative group">
                    {avatar ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={avatar} alt="Avatar" className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-lg font-bold text-slate-700 dark:text-slate-200">
                        {name ? name.charAt(0).toUpperCase() : 'U'}
                      </span>
                    )}
                  </div>

                  <div className="flex-1 min-w-[200px] space-y-2">
                    <div className="flex items-center gap-2">
                      <input
                        type="url"
                        value={avatar}
                        onChange={(e) => setAvatar(e.target.value)}
                        placeholder="Dán link ảnh đại diện (URL)..."
                        className="flex-1 px-3 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 placeholder:text-slate-400 dark:placeholder:text-slate-500 text-slate-900 dark:text-slate-100 font-medium focus:outline-none focus:border-[#87ceeb] focus:ring-1 focus:ring-[#87ceeb]/40"
                      />
                      <button
                        type="button"
                        disabled={isUploadingAvatar}
                        onClick={() => avatarInputRef.current?.click()}
                        className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center gap-1.5 shrink-0 cursor-pointer"
                      >
                        {isUploadingAvatar ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                        <span>Tải ảnh</span>
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">Gợi ý mẫu:</span>
                      <div className="flex items-center gap-1.5">
                        {PRESET_AVATARS.map((url, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setAvatar(url)}
                            className={`w-6 h-6 rounded-full overflow-hidden border cursor-pointer hover:scale-105 transition-transform ${
                              avatar === url ? 'border-[#f28d8d] ring-2 ring-[#f28d8d]/40' : 'border-slate-300 dark:border-slate-700'
                            }`}
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={url} alt="preset" className="w-full h-full object-cover" />
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Cover Image Selector */}
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-2">
                  Ảnh bìa hồ sơ (Cover Image)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="url"
                    value={coverImage}
                    onChange={(e) => setCoverImage(e.target.value)}
                    placeholder="Dán link ảnh bìa (URL)..."
                    className="flex-1 px-3 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 placeholder:text-slate-400 dark:placeholder:text-slate-500 text-slate-900 dark:text-slate-100 font-medium focus:outline-none focus:border-[#87ceeb] focus:ring-1 focus:ring-[#87ceeb]/40"
                  />
                  <button
                    type="button"
                    disabled={isUploadingCover}
                    onClick={() => coverInputRef.current?.click()}
                    className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center gap-1.5 shrink-0 cursor-pointer"
                  >
                    {isUploadingCover ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                    <span>Tải ảnh</span>
                  </button>
                  {coverImage && (
                    <button
                      type="button"
                      onClick={() => setCoverImage('')}
                      className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                      title="Gỡ ảnh bìa"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Custom Solid Color Picker */}
                <div className="mt-3 p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg">
                  <ColorPicker
                    value={coverImage.startsWith('solid:') ? coverImage.replace('solid:', '') : '#f28d8d'}
                    onChange={(hex) => setCoverImage(`solid:${hex}`)}
                    label="Tự chọn màu phẳng cho ảnh bìa (Custom Solid Color)"
                    previewText="Ảnh bìa hồ sơ"
                  />
                </div>
              </div>

              {/* Name & Email */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-1.5">
                    Họ và tên <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Nhập tên của bạn"
                    className="w-full px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 font-medium focus:outline-none focus:border-[#87ceeb] focus:ring-1 focus:ring-[#87ceeb]/40"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-1.5">
                    Email tài khoản
                  </label>
                  <div className="relative">
                    <input
                      type="email"
                      disabled
                      value={user.email}
                      className="w-full px-3 py-2 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 cursor-not-allowed font-medium"
                    />
                    <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-semibold px-1.5 py-0.2 rounded-xs bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400">
                      Đã xác thực
                    </span>
                  </div>
                </div>
              </div>

              {/* Bio */}
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-1.5">
                  Tiểu sử / Giới thiệu bản thân
                </label>
                <textarea
                  rows={2}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Chia sẻ đôi nét về vai trò, chuyên môn hoặc sở thích..."
                  className="w-full px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[#87ceeb] focus:ring-1 focus:ring-[#87ceeb]/40 resize-none font-medium"
                />
              </div>

              {/* Phone, Timezone & Language */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1">
                    <Phone className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                    <span>Số điện thoại</span>
                  </label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+84 987 654 321"
                    className="w-full px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 font-medium focus:outline-none focus:border-[#87ceeb] focus:ring-1 focus:ring-[#87ceeb]/40"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                    <span>Múi giờ</span>
                  </label>
                  <CustomSelect
                    value={timezone}
                    onChange={(val) => setTimezone(val)}
                    options={[
                      { value: 'Asia/Ho_Chi_Minh', label: 'GMT+7 (Hà Nội, TP.HCM)' },
                      { value: 'Asia/Bangkok', label: 'GMT+7 (Bangkok)' },
                      { value: 'Asia/Singapore', label: 'GMT+8 (Singapore)' },
                      { value: 'Asia/Tokyo', label: 'GMT+9 (Tokyo, Seoul)' },
                      { value: 'UTC', label: 'UTC (Giờ phối hợp quốc tế)' },
                    ]}
                    placeholder="Chọn múi giờ..."
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1">
                    <Globe className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                    <span>Ngôn ngữ</span>
                  </label>
                  <CustomSelect
                    value={language}
                    onChange={(val) => setLanguage(val)}
                    options={[
                      { value: 'vi', label: 'Tiếng Việt (VI)' },
                      { value: 'en', label: 'English (EN)' },
                    ]}
                    placeholder="Chọn ngôn ngữ..."
                  />
                </div>
              </div>

              {/* Submit */}
              <div className="pt-2 flex justify-end">
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-4 py-2 bg-[#f28d8d] hover:bg-[#e57a7a] text-white rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors shadow-xs"
                >
                  {isSaving ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Đang lưu...</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Lưu thông tin hồ sơ</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          )}

          {/* TAB 2: SECURITY */}
          {activeTab === 'security' && (
            <div className="space-y-5">
              {/* Account Overview Box */}
              <div className="p-3.5 rounded-md bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-600 dark:text-slate-400 font-medium">Trạng thái tài khoản:</span>
                  <span className="px-2 py-0.5 rounded-xs bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-400 font-semibold text-[11px]">
                    ● Đang hoạt động (ACTIVE)
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-600 dark:text-slate-400 font-medium">Phương thức đăng nhập:</span>
                  <span className="text-slate-800 dark:text-slate-200 font-semibold flex items-center gap-1.5">
                    {user?.has_password === false ? (
                      <>
                        <GoogleIcon className="w-3.5 h-3.5" />
                        <span>Google</span>
                      </>
                    ) : user?.google_id ? (
                      <>
                        <GoogleIcon className="w-3.5 h-3.5" />
                        <span>Email &amp; Google</span>
                      </>
                    ) : (
                      <span>Email &amp; Mật khẩu</span>
                    )}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-600 dark:text-slate-400 font-medium">Ngày đăng ký tham gia:</span>
                  <span className="text-slate-800 dark:text-slate-200 font-semibold flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                    {user.created_at ? new Date(user.created_at).toLocaleDateString('vi-VN') : '2026'}
                  </span>
                </div>
              </div>

              {/* Change Password Form or Google Auth Notice */}
              {user?.has_password === false ? (
                <div className="p-5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800 flex items-start gap-4">
                  <div className="w-10 h-10 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xs flex items-center justify-center shrink-0">
                    <GoogleIcon className="w-5 h-5" />
                  </div>
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        Tài khoản đang đăng nhập qua Google
                      </h3>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800">
                        <Shield className="w-3 h-3" />
                        Google OAuth
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      Tài khoản của bạn được xác thực trực tiếp qua Google nên không sử dụng mật khẩu riêng trên Planify. Mọi cài đặt bảo mật và mật khẩu được quản lý tại tài khoản Google của bạn.
                    </p>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleChangePassword} className="space-y-4">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                    <Key className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400" />
                    <span>Đổi mật khẩu tài khoản</span>
                  </h3>

                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-1.5">
                      Mật khẩu hiện tại <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="password"
                      required
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="Nhập mật khẩu hiện tại..."
                      className="w-full px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 font-medium focus:outline-none focus:border-[#87ceeb] focus:ring-1 focus:ring-[#87ceeb]/40"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-1.5">
                        Mật khẩu mới <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="password"
                        required
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="Tối thiểu 6 ký tự..."
                        className="w-full px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 font-medium focus:outline-none focus:border-[#87ceeb] focus:ring-1 focus:ring-[#87ceeb]/40"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-1.5">
                        Xác nhận mật khẩu mới <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="password"
                        required
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Nhập lại mật khẩu mới..."
                        className="w-full px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 font-medium focus:outline-none focus:border-[#87ceeb] focus:ring-1 focus:ring-[#87ceeb]/40"
                      />
                    </div>
                  </div>

                  <div className="pt-2 flex justify-end">
                    <button
                      type="submit"
                      disabled={isChangingPass}
                      className="px-4 py-2 bg-[#f28d8d] hover:bg-[#e57a7a] text-white rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors shadow-xs"
                    >
                      {isChangingPass ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Đang xử lý...</span>
                        </>
                      ) : (
                        <>
                          <Key className="w-3.5 h-3.5" />
                          <span>Cập nhật mật khẩu</span>
                        </>
                      )}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* TAB 3: INVITATIONS */}
          {activeTab === 'invitations' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                    Lời mời đang chờ ({totalInvites})
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Các lời mời tham gia Không gian làm việc và Bảng Kanban gửi tới email của bạn
                  </p>
                </div>
                <button
                  type="button"
                  onClick={fetchInvitations}
                  disabled={loadingInvites}
                  className="text-xs font-semibold text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:underline cursor-pointer disabled:opacity-50"
                >
                  Làm mới
                </button>
              </div>

              {loadingInvites ? (
                <div className="py-8 flex flex-col items-center justify-center gap-2 text-slate-500 dark:text-slate-400">
                  <Loader2 className="w-5 h-5 animate-spin text-slate-700 dark:text-slate-300" />
                  <span className="text-xs">Đang kiểm tra lời mời...</span>
                </div>
              ) : totalInvites === 0 ? (
                <div className="py-10 text-center rounded-md bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2">
                  <Mail className="w-7 h-7 text-slate-400 dark:text-slate-500 mx-auto" />
                  <p className="text-xs font-bold text-slate-800 dark:text-slate-200">Không có lời mời nào đang chờ</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
                    Khi đồng nghiệp mời bạn vào Không gian làm việc hoặc Bảng, lời mời sẽ xuất hiện ở đây.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {/* Workspace Invites */}
                  {invitations.workspaceInvites?.map((inv: any) => (
                    <div
                      key={inv.id}
                      className="p-3.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/70 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-md bg-[#ffc0cb]/30 dark:bg-[#f28d8d]/20 border border-[#ffc0cb]/80 dark:border-[#f28d8d]/40 text-[#d86969] dark:text-[#f28d8d] flex items-center justify-center shrink-0">
                          <Layers className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                              {inv.workspace?.name || 'Không gian làm việc'}
                            </span>
                            <span className="px-1.5 py-0.2 rounded-xs bg-slate-100 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 text-slate-700 dark:text-slate-200 font-semibold text-[10px]">
                              Workspace • {inv.role === 'ADMIN' ? 'Quản trị viên' : 'Thành viên'}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            Người mời: {inv.inviter?.name || inv.workspace?.owner?.name || 'Quản trị viên'} • Hết hạn:{' '}
                            {new Date(inv.expired_at).toLocaleDateString('vi-VN')}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 w-full sm:w-auto shrink-0 justify-end">
                        <button
                          type="button"
                          disabled={processingToken === inv.token}
                          onClick={() => handleRejectWorkspace(inv.token)}
                          className="px-3 py-1.5 rounded-md border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-semibold cursor-pointer transition-colors disabled:opacity-50"
                        >
                          Từ chối
                        </button>
                        <button
                          type="button"
                          disabled={processingToken === inv.token}
                          onClick={() => handleAcceptWorkspace(inv.token, inv.workspace?.id)}
                          className="px-4 py-1.5 bg-[#f28d8d] hover:bg-[#e57a7a] text-white rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer border border-[#d86969] transition-colors disabled:opacity-50"
                        >
                          {processingToken === inv.token ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <CheckCheck className="w-3.5 h-3.5" />
                          )}
                          <span>Chấp nhận</span>
                        </button>
                      </div>
                    </div>
                  ))}

                  {/* Board Invites */}
                  {invitations.boardInvites?.map((inv: any) => (
                    <div
                      key={inv.id}
                      className="p-3.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/70 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 flex items-center justify-center shrink-0">
                          <LayoutGrid className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                              {inv.board?.name || 'Bảng công việc'}
                            </span>
                            <span className="px-1.5 py-0.2 rounded-xs bg-slate-100 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 text-slate-700 dark:text-slate-200 font-semibold text-[10px]">
                              Board • {inv.role}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {inv.board?.workspace?.name ? `Thuộc: ${inv.board.workspace.name} • ` : ''}
                            Người mời: {inv.inviter?.name || 'Thành viên'} • Hết hạn:{' '}
                            {new Date(inv.expired_at).toLocaleDateString('vi-VN')}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 w-full sm:w-auto shrink-0 justify-end">
                        <button
                          type="button"
                          disabled={processingToken === inv.token}
                          onClick={() => handleRejectBoard(inv.token)}
                          className="px-3 py-1.5 rounded-md border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-semibold cursor-pointer transition-colors"
                        >
                          Từ chối
                        </button>
                        <button
                          type="button"
                          disabled={processingToken === inv.token}
                          onClick={() => handleAcceptBoard(inv.token, inv.board?.id)}
                          className="px-4 py-1.5 bg-[#f28d8d] hover:bg-[#e57a7a] text-white rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-xs transition-colors"
                        >
                          {processingToken === inv.token ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <CheckCheck className="w-3.5 h-3.5" />
                          )}
                          <span>Chấp nhận</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 4: CÀI ĐẶT THÔNG BÁO (NOTIFICATION SETTINGS) */}
          {activeTab === 'notifications' && (
            <div className="space-y-5 animate-fade-in">
              {/* Introduction header */}
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Tùy chọn nhận Thông báo</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Tùy chỉnh các sự kiện bạn muốn nhận thông báo qua chuông và thời gian thực.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={fetchNotificationPreferences}
                  disabled={loadingNotifPrefs}
                  className="px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors"
                  title="Tải lại cài đặt"
                >
                  <Clock className={`w-3.5 h-3.5 ${loadingNotifPrefs ? 'animate-spin' : ''}`} />
                  <span>Làm mới</span>
                </button>
              </div>

              {loadingNotifPrefs ? (
                <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-500 dark:text-slate-400">
                  <Loader2 className="w-6 h-6 animate-spin text-slate-700 dark:text-slate-300" />
                  <span className="text-xs font-semibold">Đang tải cài đặt thông báo...</span>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Group 1: Lời mời & Thành viên */}
                  <div className="p-4 rounded-md bg-slate-50/60 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
                    <div className="flex items-center gap-2 pb-2 border-b border-slate-200 dark:border-slate-700">
                      <UserPlus className="w-4 h-4 text-slate-700 dark:text-slate-300" />
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                        Lời mời & Thành viên nhóm
                      </span>
                    </div>

                    {/* Toggle: Lời mời tham gia */}
                    <div className="flex items-center justify-between gap-4 py-1">
                      <div className="space-y-0.5">
                        <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                          Lời mời tham gia Workspace & Bảng
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Nhận thông báo khi quản trị viên hoặc thành viên mời bạn vào Workspace/Board mới.
                        </div>
                      </div>
                      <label className="relative inline-flex items-center cursor-pointer shrink-0">
                        <input
                          type="checkbox"
                          checked={notifPreferences.invitations}
                          onChange={(e) =>
                            setNotifPreferences((prev) => ({
                              ...prev,
                              invitations: e.target.checked,
                            }))
                          }
                          className="sr-only peer"
                        />
                        <div className="w-11 h-6 bg-slate-200 dark:bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#f28d8d]"></div>
                      </label>
                    </div>

                    {/* Toggle: Bị xóa khỏi Workspace / Board */}
                    <div className="flex items-center justify-between gap-4 py-1 border-t border-slate-200/60 dark:border-slate-700/70 pt-2.5">
                      <div className="space-y-0.5">
                        <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                          Thông báo xóa thành viên
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Nhận thông báo khi bạn bị quản trị viên xóa khỏi Không gian làm việc hoặc Bảng.
                        </div>
                      </div>
                      <label className="relative inline-flex items-center cursor-pointer shrink-0">
                        <input
                          type="checkbox"
                          checked={notifPreferences.removals}
                          onChange={(e) =>
                            setNotifPreferences((prev) => ({
                              ...prev,
                              removals: e.target.checked,
                            }))
                          }
                          className="sr-only peer"
                        />
                        <div className="w-11 h-6 bg-slate-200 dark:bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#f28d8d]"></div>
                      </label>
                    </div>
                  </div>

                  {/* Group 2: Thẻ & Nhiệm vụ */}
                  <div className="p-4 rounded-md bg-slate-50/60 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
                    <div className="flex items-center gap-2 pb-2 border-b border-slate-200 dark:border-slate-700">
                      <CheckCircle2 className="w-4 h-4 text-slate-700 dark:text-slate-300" />
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                        Thẻ & Phân công công việc
                      </span>
                    </div>

                    {/* Toggle: Phân công thẻ */}
                    <div className="flex items-center justify-between gap-4 py-1">
                      <div className="space-y-0.5">
                        <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                          Phân công thẻ & Checklist
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Nhận thông báo khi bạn được gán phụ trách thẻ hoặc mục việc cụ thể.
                        </div>
                      </div>
                      <label className="relative inline-flex items-center cursor-pointer shrink-0">
                        <input
                          type="checkbox"
                          checked={notifPreferences.assignments}
                          onChange={(e) =>
                            setNotifPreferences((prev) => ({
                              ...prev,
                              assignments: e.target.checked,
                            }))
                          }
                          className="sr-only peer"
                        />
                        <div className="w-11 h-6 bg-slate-200 dark:bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#f28d8d]"></div>
                      </label>
                    </div>

                    {/* Toggle: Nhắc tên @Mention */}
                    <div className="flex items-center justify-between gap-4 py-1 border-t border-slate-200/60 dark:border-slate-700/70 pt-2.5">
                      <div className="space-y-0.5">
                        <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                          Nhắc tên (@Mention)
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Nhận thông báo khi có ai đó nhắc tên bạn (@tên) trong bình luận hoặc thẻ.
                        </div>
                      </div>
                      <label className="relative inline-flex items-center cursor-pointer shrink-0">
                        <input
                          type="checkbox"
                          checked={notifPreferences.mentions}
                          onChange={(e) =>
                            setNotifPreferences((prev) => ({
                              ...prev,
                              mentions: e.target.checked,
                            }))
                          }
                          className="sr-only peer"
                        />
                        <div className="w-11 h-6 bg-slate-200 dark:bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#f28d8d]"></div>
                      </label>
                    </div>
                  </div>

                  {/* Group 3: Thời hạn & Thảo luận */}
                  <div className="p-4 rounded-md bg-slate-50/60 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
                    <div className="flex items-center gap-2 pb-2 border-b border-slate-200 dark:border-slate-700">
                      <AlarmClock className="w-4 h-4 text-slate-700 dark:text-slate-300" />
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                        Thời hạn & Thảo luận
                      </span>
                    </div>

                    {/* Toggle: Hạn chót & Quá hạn */}
                    <div className="flex items-center justify-between gap-4 py-1">
                      <div className="space-y-0.5">
                        <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                          Nhắc nhở Hạn chót & Quá hạn
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Tự động nhắc khi công việc sắp đến hạn hoặc bị quá hạn.
                        </div>
                      </div>
                      <label className="relative inline-flex items-center cursor-pointer shrink-0">
                        <input
                          type="checkbox"
                          checked={notifPreferences.due_reminders}
                          onChange={(e) =>
                            setNotifPreferences((prev) => ({
                              ...prev,
                              due_reminders: e.target.checked,
                            }))
                          }
                          className="sr-only peer"
                        />
                        <div className="w-11 h-6 bg-slate-200 dark:bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#f28d8d]"></div>
                      </label>
                    </div>

                    {/* Toggle: Bình luận */}
                    <div className="flex items-center justify-between gap-4 py-1 border-t border-slate-200/60 dark:border-slate-700/70 pt-2.5">
                      <div className="space-y-0.5">
                        <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                          Bình luận mới trong thẻ
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Nhận thông báo khi có bình luận mới trong các thẻ bạn đang tham gia.
                        </div>
                      </div>
                      <label className="relative inline-flex items-center cursor-pointer shrink-0">
                        <input
                          type="checkbox"
                          checked={notifPreferences.comments}
                          onChange={(e) =>
                            setNotifPreferences((prev) => ({
                              ...prev,
                              comments: e.target.checked,
                            }))
                          }
                          className="sr-only peer"
                        />
                        <div className="w-11 h-6 bg-slate-200 dark:bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#f28d8d]"></div>
                      </label>
                    </div>
                  </div>

                  {/* Save Button */}
                  <div className="flex justify-end pt-2">
                    <button
                      type="button"
                      disabled={isSavingNotifPrefs}
                      onClick={handleSaveNotifPreferences}
                      className="px-4 py-2 bg-[#f28d8d] hover:bg-[#e57a7a] text-white text-xs font-semibold rounded-md flex items-center gap-1.5 cursor-pointer shadow-xs disabled:opacity-50 transition-colors"
                    >
                      {isSavingNotifPrefs ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Đang lưu cài đặt...</span>
                        </>
                      ) : (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>Lưu cài đặt thông báo</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
