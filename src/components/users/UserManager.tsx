import { useState } from 'react';
import { Plus, Search, Edit, UserCheck, Crown, Shield, User } from 'lucide-react';
import { User as UserType } from '../../types';
import { useApp } from '../../context/SupabaseAppContext';
import { usersService } from '../../lib/services';
import { UserModal } from './UserModal';
import { swalConfig } from '../../lib/sweetAlert';

export function UserManager() {
  const { state, dispatch } = useApp();
  const callerRole = state.currentUser?.role || 'cashier';
  const isManager = callerRole === 'manager';
  const isAdmin = callerRole === 'admin';
  const [searchTerm, setSearchTerm] = useState('');
  const [showUserModal, setShowUserModal] = useState(false);
  const [editingUser, setEditingUser] = useState<UserType | null>(null);
  const [loading, setLoading] = useState(false);

  const visibleUsers = state.users.filter(user =>
    (isManager && (user.role === 'admin' || user.role === 'cashier')) ||
    (isAdmin && user.role === 'cashier')
  );
  const filteredUsers = visibleUsers.filter(user =>
    user.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    user.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
    (user.phone || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
    user.username.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const handleEditUser = (user: UserType) => {
    setEditingUser(user);
    setShowUserModal(true);
  };

  const handleAddUser = () => {
    setEditingUser(null);
    setShowUserModal(true);
  };

  const toggleUserStatus = async (user: UserType) => {
    const canManageTarget = (isManager && (user.role === 'admin' || user.role === 'cashier')) ||
      (isAdmin && user.role === 'cashier');
    if (!canManageTarget || user.id === state.currentUser?.id) {
      swalConfig.warning('You can only change the status of permitted staff accounts.');
      return;
    }

    if (user.active) {
      const confirmation = await swalConfig.confirm(
        'Deactivate this account?',
        `${user.name} will lose access, while their sales and shift history stay attached to the account.`,
        'Deactivate account'
      );
      if (!confirmation.isConfirmed) return;
    }

    setLoading(true);
    swalConfig.loading(`${user.active ? 'Deactivating' : 'Activating'} user...`);
    try {
      const updatedUser = await usersService.update(user.id, { ...user, active: !user.active });
      dispatch({ 
        type: 'SET_USERS', 
        payload: state.users.map(u => u.id === user.id ? updatedUser : u)
      });
      swalConfig.success(`User ${user.active ? 'deactivated' : 'activated'} successfully!`);
    } catch (error) {
      swalConfig.error(`Error updating user: ${error instanceof Error ? error.message : 'Unknown error'}`);
    } finally {
      setLoading(false);
      swalConfig.close();
    }
  };

  const getRoleIcon = (role: string) => {
    switch (role) {
      case 'manager':
        return <Crown className="h-4 w-4" />;
      case 'admin':
        return <Shield className="h-4 w-4" />;
      default:
        return <User className="h-4 w-4" />;
    }
  };

  const getRoleColor = (role: string) => {
    switch (role) {
      case 'manager':
        return 'badge-warning';
      case 'admin':
        return 'badge-info';
      default:
        return 'badge-purple';
    }
  };

  const activeUsers = visibleUsers.filter(u => u.active).length;
  const adminUsers = visibleUsers.filter(u => u.role === 'admin').length;
  const inactiveUsers = visibleUsers.length - activeUsers;

  return (
    <div className="p-4 lg:p-6 space-y-6 bg-gray-50 min-h-full">
      {/* Header */}
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center space-y-4 lg:space-y-0">
        <div>
          <h1 className="text-2xl lg:text-3xl font-bold text-gray-900">Team accounts</h1>
          <p className="text-gray-600 mt-1">{isManager ? 'Create and manage admin and cashier accounts in this business.' : 'Create cashier accounts and manage their access in this business.'}</p>
        </div>
        
        <button
          onClick={handleAddUser}
          disabled={loading}
          className="btn btn-primary btn-lg disabled:opacity-50"
        >
          <Plus className="h-5 w-5" />
          <span>{isManager ? 'Add staff member' : 'Add cashier'}</span>
        </button>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 lg:gap-6">
        <div className="stat-card bg-gradient-to-br from-amber-500 to-amber-600">
          <div className="flex items-center justify-between relative z-10">
            <div>
              <p className="text-amber-100 text-sm font-medium">{isManager ? 'Staff accounts' : 'Cashier accounts'}</p>
              <p className="text-2xl lg:text-3xl font-bold text-white">{visibleUsers.length}</p>
            </div>
            <div className="bg-white/20 p-3 rounded-2xl">
              <User className="h-6 w-6 lg:h-8 lg:w-8 text-white" />
            </div>
          </div>
        </div>

        <div className="stat-card bg-gradient-to-br from-green-500 to-green-600">
          <div className="flex items-center justify-between relative z-10">
            <div>
              <p className="text-green-100 text-sm font-medium">Active Users</p>
              <p className="text-2xl lg:text-3xl font-bold text-white">{activeUsers}</p>
            </div>
            <div className="bg-white/20 p-3 rounded-2xl">
              <UserCheck className="h-6 w-6 lg:h-8 lg:w-8 text-white" />
            </div>
          </div>
        </div>

        <div className="stat-card bg-gradient-to-br from-purple-500 to-purple-600">
          <div className="flex items-center justify-between relative z-10">
            <div>
              <p className="text-purple-100 text-sm font-medium">{isManager ? 'Admins' : 'Inactive cashiers'}</p>
              <p className="text-2xl lg:text-3xl font-bold text-white">{isManager ? adminUsers : inactiveUsers}</p>
            </div>
            <div className="bg-white/20 p-3 rounded-2xl">
              {isManager ? <Crown className="h-6 w-6 lg:h-8 lg:w-8 text-white" /> : <User className="h-6 w-6 lg:h-8 lg:w-8 text-white" />}
            </div>
          </div>
        </div>

      </div>

      {/* Controls */}
      <div className="card p-4 lg:p-6">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center space-y-4 sm:space-y-0 gap-4">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 h-5 w-5" />
            <input
              type="text"
              placeholder="Search users..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="input pl-10"
              aria-label="Search users by name, username, email, or phone"
            />
          </div>
        </div>
      </div>

      {/* Users Table */}
      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="table">
            <thead className="table-header">
              <tr>
                <th className="table-header-cell">User</th>
                <th className="table-header-cell">Role</th>
                <th className="table-header-cell">Last Login</th>
                <th className="table-header-cell">Status</th>
                <th className="table-header-cell text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-200">
              {filteredUsers.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-6 py-14 text-center">
                    <User className="mx-auto h-10 w-10 text-gray-300" />
                    <p className="mt-3 font-semibold text-gray-700">No users found</p>
                    <p className="mt-1 text-sm text-gray-500">Try a different search, or add a team member.</p>
                  </td>
                </tr>
              )}
              {filteredUsers.map((user) => (
                <tr key={user.id} className="table-row">
                  <td className="table-cell">
                    <div className="flex items-center space-x-3">
                      <div className="h-10 w-10 bg-gradient-to-br from-amber-500 to-purple-600 rounded-full flex items-center justify-center">
                        {user.avatar ? (
                          <img 
                            src={user.avatar} 
                            alt={user.name}
                            className="h-10 w-10 rounded-full object-cover"
                          />
                        ) : (
                          <span className="text-white font-bold text-sm">
                            {user.name.split(' ').map(n => n[0]).join('').toUpperCase()}
                          </span>
                        )}
                      </div>
                      <div>
                        <div className="text-sm font-semibold text-gray-900">{user.name}{user.isDemo && <span className="ml-2 rounded-full bg-violet-100 px-2 py-0.5 text-xs font-semibold text-violet-800">Demo</span>}</div>
                        <div className="text-xs text-gray-500">@{user.username}</div>
                        <div className="text-xs text-gray-500">{user.phone || user.email || 'No contact set'}</div>
                      </div>
                    </div>
                  </td>
                  <td className="table-cell">
                    <span className={`badge ${getRoleColor(user.role)} flex items-center space-x-1`}>
                      {getRoleIcon(user.role)}
                      <span>{user.role === 'manager' ? 'Business manager' : user.role === 'admin' ? 'Business admin' : 'Cashier'}</span>
                    </span>
                  </td>
                  <td className="table-cell">
                    {user.lastLogin ? (
                      <div className="text-xs">
                        <div>{user.lastLogin.toLocaleDateString()}</div>
                        <div className="text-gray-500">{user.lastLogin.toLocaleTimeString()}</div>
                      </div>
                    ) : (
                      <span className="text-gray-400 text-xs">Never</span>
                    )}
                  </td>
                  <td className="table-cell">
                    {isManager || isAdmin ? (
                      <button
                        onClick={() => toggleUserStatus(user)}
                        disabled={loading || user.id === state.currentUser?.id}
                        aria-label={`${user.active ? 'Deactivate' : 'Activate'} ${user.name}`}
                        className={`badge ${user.active ? 'badge-success' : 'badge-danger'} cursor-pointer hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-50`}
                      >
                        {user.active ? 'Active' : 'Inactive'}
                      </button>
                    ) : (
                      <span className={`badge ${user.active ? 'badge-success' : 'badge-danger'}`}>
                        {user.active ? 'Active' : 'Inactive'}
                      </span>
                    )}
                  </td>
                  <td className="table-cell text-right">
                    <div className="flex items-center justify-end space-x-2">
                      {isManager && (user.role === 'admin' || user.role === 'cashier') && (
                        <button
                        onClick={() => handleEditUser(user)}
                        disabled={loading}
                        className="text-amber-600 hover:text-amber-900 p-2 rounded-lg hover:bg-amber-50 transition-colors disabled:opacity-50"
                        aria-label={`Edit ${user.name}`}
                      >
                        <Edit className="h-4 w-4" />
                      </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <UserModal
        isOpen={showUserModal}
        onClose={() => setShowUserModal(false)}
        user={editingUser}
        callerRole={callerRole}
      />
    </div>
  );
}
