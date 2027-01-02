import React, { useState, useEffect } from 'react';
import { X, User, Mail, Lock, Shield, Crown, Phone } from 'lucide-react';
import { User as UserType } from '../../types';
import { useApp } from '../../context/SupabaseAppContext';
import { usersService } from '../../lib/services';
import { supabase } from '../../lib/supabase';
import { swalConfig } from '../../lib/sweetAlert';
import { isValidCashierPin, normalizePhoneNumber } from '../../lib/phone';

interface UserModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved?: () => void;
  user?: UserType | null;
  callerRole?: UserType['role'];
}

async function getFunctionErrorMessage(error: unknown): Promise<string> {
  if (error && typeof error === 'object' && 'context' in error) {
    const context = (error as { context?: unknown }).context;
    if (context instanceof Response) {
      try {
        const body = await context.clone().json() as { error?: unknown };
        if (typeof body.error === 'string') return body.error;
      } catch {
        // Fall back to the SDK message when the function response is not JSON.
      }
    }
  }
  return error instanceof Error ? error.message : 'Unknown error';
}

export function UserModal({ isOpen, onClose, onSaved, user, callerRole = 'admin' }: UserModalProps) {
  const { state, dispatch } = useApp();
  const [loading, setLoading] = useState(false);
  const [formData, setFormData] = useState({
    username: '',
    name: '',
    email: '',
    password: '',
    phone: '',
    pin: '',
    role: 'cashier' as 'admin' | 'manager' | 'cashier',
    active: true,
    avatar: ''
  });

  useEffect(() => {
    if (user) {
      setFormData({
        username: user.username,
        name: user.name,
        email: user.email || '',
        password: '', // Don't pre-fill password for existing users
        phone: user.phone || '',
        pin: '',
        role: user.role === 'platform_owner' ? 'admin' : user.role,
        active: user.active,
        avatar: user.avatar || ''
      });
    } else {
      setFormData({
        username: '',
        name: '',
        email: '',
        password: '',
        phone: '',
        pin: '',
        role: 'cashier',
        active: true,
        avatar: ''
      });
    }
  }, [user, callerRole]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    try {
      if (formData.role === 'cashier') {
        const pinIsRequired = !user || user.role !== 'cashier' || !user.phone;
        if (!normalizePhoneNumber(formData.phone)) {
          swalConfig.error('Enter a valid cashier phone number, such as 0712 345 678.');
          return;
        }
        if ((pinIsRequired || formData.pin) && !isValidCashierPin(formData.pin)) {
          swalConfig.error('Choose a six-digit PIN that is not repeated or sequential.');
          return;
        }
      }

      if (user) {
        if (formData.role !== 'cashier' && (user.role === 'cashier' || user.email !== formData.email.trim()) && formData.password.length < 8) {
          swalConfig.error('Enter a password with at least 8 characters when assigning an email login.');
          return;
        }
        const updatedUser = await usersService.update(user.id, {
          businessId: user.businessId,
          businessName: user.businessName,
          isDemo: user.isDemo,
          username: formData.username,
          name: formData.name,
          email: formData.email,
          password: formData.password || undefined,
          phone: formData.phone,
          pin: formData.pin || undefined,
          role: formData.role,
          active: formData.active,
          avatar: formData.avatar || undefined
        });
        dispatch({ type: 'SET_USERS', payload: state.users.map(u => u.id === user.id ? updatedUser : u) });
        onSaved?.();
      } else {
        if (formData.role !== 'cashier' && (!formData.password || formData.password.length < 8)) {
          swalConfig.error('Password must be at least 8 characters long');
          return;
        }

        const { data, error: createError } = await supabase.functions.invoke<{
          user: {
            id: string;
            username: string;
            name: string;
            email: string | null;
            phone: string | null;
            role: UserType['role'];
            permissions: string[] | null;
            active: boolean;
            avatar: string | null;
          };
        }>('create-user', {
          body: {
            name: formData.name,
            role: formData.role,
            active: formData.active,
            avatar: formData.avatar || null,
            ...(formData.role === 'cashier'
              ? { phone: formData.phone, pin: formData.pin }
              : { username: formData.username, email: formData.email, password: formData.password })
          }
        });

        if (createError) throw createError;
        if (!data?.user) throw new Error('The user provisioning service returned no profile.');
        const profileData = data.user;

        const newUser: UserType = {
          id: profileData.id,
          username: profileData.username,
          name: profileData.name,
          email: profileData.email || '',
          phone: profileData.phone || undefined,
          role: profileData.role,
          permissions: profileData.permissions || [],
          active: profileData.active,
          avatar: profileData.avatar || undefined,
          businessId: state.currentUser?.businessId,
          businessName: state.currentUser?.businessName,
        };

        dispatch({ 
          type: 'SET_USERS', 
          payload: [...state.users, newUser]
        });
      }

      onClose();
    } catch (error) {
      const message = await getFunctionErrorMessage(error);
      swalConfig.error(`Error ${user ? 'updating' : 'creating'} user: ${message}`);
    } finally {
      setLoading(false);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value, type } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: type === 'checkbox' ? (e.target as HTMLInputElement).checked : value
    }));
  };

  const rolePermissions = {
    admin: ['Business operations and reports', 'Create cashier accounts', 'Cannot promote or edit staff accounts'],
    manager: ['Manage business staff', 'Update business settings', 'Approve stock adjustments'],
    cashier: ['POS operations', 'Basic sales', 'Customer lookup', 'Receipt printing']
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
          <h2 className="text-xl font-bold text-gray-900 flex items-center space-x-2">
            <User className="h-6 w-6 text-amber-600" />
            <span>{user ? 'Edit User' : 'Add New User'}</span>
          </h2>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 transition-colors"
          >
            <X className="h-6 w-6" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Full Name *
              </label>
              <div className="relative">
                <User className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400" />
                <input
                  type="text"
                  name="name"
                  value={formData.name}
                  onChange={handleChange}
                  required
                  className="input pl-10"
                  placeholder="Enter full name"
                />
              </div>
            </div>

            {formData.role === 'cashier' ? (
              <>
                <div>
                  <label className="mb-2 block text-sm font-medium text-gray-700">Cashier phone number *</label>
                  <div className="relative">
                    <Phone className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                    <input type="tel" name="phone" autoComplete="tel" value={formData.phone} onChange={handleChange} required className="input pl-10" placeholder="0712 345 678" />
                  </div>
                </div>
                <div>
                  <label className="mb-2 block text-sm font-medium text-gray-700">Six-digit cashier PIN {user?.role === 'cashier' && user.phone ? '(optional reset)' : '*'}</label>
                  <div className="relative">
                    <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                    <input type="password" name="pin" inputMode="numeric" autoComplete="new-password" pattern="[0-9]{6}" minLength={6} maxLength={6} value={formData.pin} onChange={event => setFormData(previous => ({ ...previous, pin: event.target.value.replace(/\D/g, '').slice(0, 6) }))} required={!user || user.role !== 'cashier' || !user.phone} className="input pl-10 text-center tracking-[0.5em]" placeholder={user?.role === 'cashier' && user.phone ? 'Leave blank to keep current PIN' : 'Set cashier PIN'} />
                  </div>
                  <p className="mt-1 text-xs text-gray-500">Avoid repeated digits and simple sequences. The cashier signs in with this phone number and PIN.</p>
                </div>
              </>
            ) : (
              <>
                <div>
                  <label className="mb-2 block text-sm font-medium text-gray-700">Username *</label>
                  <input type="text" name="username" value={formData.username} onChange={handleChange} required className="input" placeholder="Enter username" disabled={Boolean(user) && callerRole !== 'platform_owner'} />
                  <p className="mt-1 text-xs text-gray-500">Usernames must be unique across all businesses.</p>
                </div>
                <div>
                  <label className="mb-2 block text-sm font-medium text-gray-700">Email *</label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                    <input type="email" name="email" value={formData.email} onChange={handleChange} required className="input pl-10" placeholder="Enter email address" disabled={Boolean(user?.email) && callerRole !== 'platform_owner'} />
                  </div>
                </div>
                {(!user || user.role === 'cashier' || callerRole === 'platform_owner') && (
                  <div>
                    <label className="mb-2 block text-sm font-medium text-gray-700">Account password {user && callerRole === 'platform_owner' ? '(optional)' : '*'}</label>
                    <div className="relative">
                      <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                      <input type="password" name="password" value={formData.password} onChange={handleChange} required={!user || user.role === 'cashier'} minLength={8} className="input pl-10" placeholder={user && callerRole === 'platform_owner' ? 'Leave blank to keep current password' : 'At least 8 characters'} />
                    </div>
                  </div>
                )}
              </>
            )}

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Business role *
              </label>
              <div className="relative">
                <Shield className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400" />
                <select
                  name="role"
                  value={formData.role}
                  onChange={handleChange}
                  className="select pl-10"
                  disabled={user?.id === state.currentUser?.id} // Prevent self-role change
                >
                  <option value="cashier">Cashier</option>
                  {(callerRole === 'manager' || callerRole === 'platform_owner') && <option value="admin">Business admin</option>}
                  {callerRole === 'platform_owner' && <option value="manager">Business manager</option>}
                </select>
              </div>
            </div>
          </div>

          {/* Role Permissions Display */}
          <div className="bg-gray-50 rounded-xl p-4">
            <h3 className="text-sm font-semibold text-gray-900 mb-3 flex items-center space-x-2">
              {formData.role === 'manager' && <Crown className="h-4 w-4 text-amber-500" />}
              {formData.role === 'admin' && <Shield className="h-4 w-4 text-amber-500" />}
              {formData.role === 'cashier' && <User className="h-4 w-4 text-gray-500" />}
              <span className="capitalize">{formData.role} Permissions</span>
            </h3>
            <ul className="text-xs text-gray-600 space-y-1">
              {rolePermissions[formData.role].map((permission, index) => (
                <li key={index} className="flex items-center space-x-2">
                  <div className="w-1 h-1 bg-gray-400 rounded-full"></div>
                  <span>{permission}</span>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Avatar URL (Optional)
            </label>
            <input
              type="url"
              name="avatar"
              value={formData.avatar}
              onChange={handleChange}
              className="input"
              placeholder="https://example.com/avatar.jpg"
            />
          </div>

          <div className="flex items-center space-x-3">
            <input
              type="checkbox"
              id="active"
              name="active"
              checked={formData.active}
              onChange={handleChange}
              className="rounded border-gray-300 text-amber-600 focus:ring-amber-500"
              disabled={user?.id === state.currentUser?.id} // Prevent self-deactivation
            />
            <label htmlFor="active" className="text-sm font-medium text-gray-700">
              Active User
            </label>
          </div>

          <div className="flex justify-end space-x-3 pt-6 border-t border-gray-100">
            <button
              type="button"
              onClick={onClose}
              className="btn btn-secondary btn-md"
              disabled={loading}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary btn-md"
              disabled={loading}
            >
              {loading ? 'Saving...' : (user ? 'Update User' : 'Create User')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
