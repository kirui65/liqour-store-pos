import React, { createContext, useContext, useEffect, useRef, useState } from 'react'
import Swal from 'sweetalert2'
import { User as SupabaseUser, Session } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { User } from '../types'
import { usersService } from '../lib/services'
import { swalConfig } from '../lib/sweetAlert'

interface AuthContextType {
  user: SupabaseUser | null
  profile: User | null
  session: Session | null
  loading: boolean
  signIn: (email: string, password: string) => Promise<void>
  requestPlatformOwnerOtp: (email: string) => Promise<void>
  requestPlatformOwnerPasswordReset: (email: string) => Promise<void>
  verifyPlatformOwnerOtp: (email: string, token: string) => Promise<void>
  signInWithPin: (phone: string, pin: string) => Promise<string>
  signOut: () => Promise<void>
  updateProfile: (updates: Partial<User>) => Promise<void>
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

function normalizeUserRole(role: string | null | undefined, isPlatformOwner = false): User['role'] {
  if (isPlatformOwner) return 'platform_owner'
  return role === 'admin' || role === 'manager' ? role : 'cashier'
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : typeof error === 'string' ? error : 'Unknown error'
}

async function getFunctionErrorMessage(error: unknown, fallback: string): Promise<string> {
  if (error && typeof error === 'object' && 'context' in error) {
    const context = (error as { context?: unknown }).context
    if (context instanceof Response) {
      try {
        const body = await context.clone().json() as { error?: unknown }
        if (typeof body.error === 'string') return body.error
      } catch {
        // Use the SDK error message if the function returned a non-JSON response.
      }
    }
  }
  return error instanceof Error ? error.message : fallback
}

// Helper function to convert auth error messages to user-friendly text
function getAuthErrorMessage(errorMessage: string): string {
  const message = errorMessage.toLowerCase()
  if (message.includes('email_address_invalid') || (message.includes('email address') && message.includes('invalid'))) {
    return 'Use a real email address with a public domain. Supabase cannot confirm addresses ending in .local.'
  }
  if (message.includes('email_address_not_authorized') || message.includes('email address not authorized')) {
    return 'Supabase email can only be sent to members of this project’s organization until custom SMTP is configured.'
  }
  if (message.includes('over_email_send_rate_limit') || message.includes('email rate limit')) {
    return 'The project reached its built-in email limit. Wait before trying again or configure custom SMTP.'
  }
  if (message.includes('invalid login credentials')) {
    return 'Invalid email or password. Please check your credentials and try again.'
  }
  if (message.includes('email not confirmed')) {
    return 'Please check your email and click the confirmation link to activate your account.'
  }
  if (message.includes('user already registered')) {
    return 'An account with this email already exists. Please sign in instead.'
  }
  if (message.includes('password should be at least')) {
    return 'Password must be at least 6 characters long.'
  }
  if (message.includes('invalid email')) {
    return 'Please enter a valid email address.'
  }
  if (message.includes('too many requests')) {
    return 'Too many attempts. Please wait a few minutes before trying again.'
  }
  if (message.includes('network error') || message.includes('failed to fetch')) {
    return 'Network connection issue. Please check your internet connection.'
  }
  // Default fallback message
  return 'An unexpected error occurred. Please try again.'
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SupabaseUser | null>(null)
  const [profile, setProfile] = useState<User | null>(null)
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const profileRequest = useRef(0)

  useEffect(() => {
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      const requestId = ++profileRequest.current
      setSession(nextSession)
      setUser(nextSession?.user ?? null)
      if (nextSession?.user) {
        setProfile(null)
        setLoading(true)
        // Keep profile queries outside the auth callback to avoid blocking auth events.
        setTimeout(() => void loadProfile(nextSession.user.id, requestId), 0)
      } else {
        setProfile(null)
        setLoading(false)
      }
    })

    return () => subscription.unsubscribe()
  }, [])

  async function loadProfile(userId: string, requestId: number) {
    try {
      const { data, error } = await supabase
        .from('users')
        .select('*')
        .eq('id', userId)
        .single()

      if (error) throw error

      if (requestId !== profileRequest.current) return
      if (!data || data.active !== true) {
        setProfile(null)
        swalConfig.error('This account is inactive. Ask an administrator to reactivate it.')
        await supabase.auth.signOut({ scope: 'local' })
        return
      }

      const { data: membership, error: membershipError } = await supabase
        .from('business_memberships')
        .select('business_id, role, active')
        .eq('user_id', userId)
        .maybeSingle()
      if (membershipError) throw membershipError

      const isPlatformOwner = data.is_platform_owner === true
      let businessName: string | undefined
      if (membership?.active && !isPlatformOwner) {
        const { data: business, error: businessError } = await supabase
          .from('businesses')
          .select('name, status')
          .eq('id', membership.business_id)
          .maybeSingle()
        if (businessError) throw businessError
        if (business?.status !== 'active') throw new Error('This business is not active.')
        businessName = business.name
      } else if (!isPlatformOwner) {
        throw new Error('This account is not assigned to an active business.')
      }

      setProfile({
        id: data.id,
        username: data.username,
        name: data.name,
        email: data.email || '',
        phone: data.phone || undefined,
        role: normalizeUserRole(membership?.role || data.role, isPlatformOwner),
        businessId: membership?.active && !isPlatformOwner ? membership.business_id : undefined,
        businessName,
        isPlatformOwner,
        permissions: data.permissions || [],
        active: true,
        lastLogin: data.last_login ? new Date(data.last_login) : undefined,
        avatar: data.avatar || undefined
      })
    } catch (error) {
      if (requestId !== profileRequest.current) return
      console.error('Error loading profile:', error)
      Swal.fire({
        icon: 'error',
        title: 'Profile Error',
        text: 'Unable to verify this account. Please sign in again.',
        toast: true,
        position: 'top-end',
        showConfirmButton: false,
        timer: 5000,
        timerProgressBar: true
      })
      await supabase.auth.signOut({ scope: 'local' })
    } finally {
      if (requestId === profileRequest.current) setLoading(false)
    }
  }

  async function signIn(email: string, password: string) {
    setLoading(true)
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email,
        password,
      })
      if (error) throw error
      
      // Profile activation is verified asynchronously by the auth listener.
    } catch (error) {
      setLoading(false)
      
      // Show error toast with our styled config
      swalConfig.error(`Sign In Failed: ${getAuthErrorMessage(getErrorMessage(error))}`);
      throw error
    }
  }

  async function requestPlatformOwnerOtp(email: string) {
    const normalizedEmail = email.trim().toLowerCase()
    const { data, error } = await supabase.functions.invoke('create-platform-owner', {
      body: { action: 'send_login_otp', email: normalizedEmail },
    })
    if (error) {
      const message = await getFunctionErrorMessage(error, 'Could not request a sign-in code.')
      swalConfig.error(message)
      throw error
    }
    if (data?.error) {
      swalConfig.error(data.error)
      throw new Error(data.error)
    }
  }

  async function requestPlatformOwnerPasswordReset(email: string) {
    const normalizedEmail = email.trim().toLowerCase()
    const { data, error } = await supabase.functions.invoke('create-platform-owner', {
      body: { action: 'send_password_reset', email: normalizedEmail },
    })
    if (error) {
      const message = await getFunctionErrorMessage(error, 'Could not request a password reset email.')
      swalConfig.error(message)
      throw error
    }
    if (data?.error) {
      swalConfig.error(data.error)
      throw new Error(data.error)
    }
  }

  async function verifyPlatformOwnerOtp(email: string, token: string) {
    setLoading(true)
    const normalizedEmail = email.trim().toLowerCase()
    try {
      const { data, error } = await supabase.auth.verifyOtp({
        email: normalizedEmail,
        token: token.trim(),
        type: 'magiclink',
      })
      if (error) throw error
      if (!data.user) throw new Error('The sign-in code did not return an account.')

      const { data: owner, error: ownerError } = await supabase
        .from('users')
        .select('active, is_platform_owner')
        .eq('id', data.user.id)
        .maybeSingle()
      if (ownerError) throw ownerError
      if (!owner?.active || owner.is_platform_owner !== true) {
        await supabase.auth.signOut({ scope: 'local' })
        throw new Error('This code is not valid for an active platform owner account.')
      }
    } catch (error) {
      setLoading(false)
      const message = getAuthErrorMessage(getErrorMessage(error))
      swalConfig.error(message === 'An unexpected error occurred. Please try again.' ? getErrorMessage(error) : message)
      throw error
    }
  }

  async function signInWithPin(phone: string, pin: string) {
    setLoading(true)
    try {
      const { data, error } = await supabase.functions.invoke('cashier-pin', {
        body: { phone: phone.trim(), pin },
      })
      if (error) throw error
      if (data?.error) throw new Error(data.error)
      if (!data?.session?.access_token || !data?.session?.refresh_token) {
        throw new Error('Cashier PIN sign-in returned no session.')
      }

      const { error: sessionError } = await supabase.auth.setSession({
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
      })
      if (sessionError) throw sessionError
      swalConfig.success('Cashier session started.');
      return data.cashier_id as string
    } catch (error) {
      setLoading(false)
      const message = await getFunctionErrorMessage(error, 'Unable to verify the cashier PIN.')
      swalConfig.error(message)
      throw error
    }
  }

  async function signOut() {
    setLoading(true)
    profileRequest.current += 1
    try {
      const { error } = await supabase.auth.signOut({ scope: 'local' })
      if (error) throw error
      setUser(null)
      setProfile(null)
      setSession(null)
      setLoading(false)
      swalConfig.success('Signed Out! You have been successfully signed out.');
    } catch (error) {
      setLoading(false)
      
      // Show error toast with our styled config
      swalConfig.error(`Sign Out Failed: ${getAuthErrorMessage(getErrorMessage(error))}`);
      throw error
    }
  }

  async function updateProfile(updates: Partial<User>) {
    if (!user) throw new Error('No user logged in')

    if (profile?.isPlatformOwner) {
      const ownerUpdates: { name?: string; username?: string } = {}
      if (typeof updates.name === 'string') ownerUpdates.name = updates.name
      if (typeof updates.username === 'string') ownerUpdates.username = updates.username
      if (Object.keys(ownerUpdates).length === 0) return

      const { data, error } = await supabase
        .from('users')
        .update(ownerUpdates)
        .eq('id', user.id)
        .select('id')
        .single()
      if (error) throw error
      if (!data) throw new Error('Could not update the platform owner profile.')
      setProfile(current => current ? { ...current, ...ownerUpdates } : current)
      return
    }

    const updatedProfile = await usersService.update(user.id, updates)
    setProfile(updatedProfile)
  }

  const value = {
    user,
    profile,
    session,
    loading,
    signIn,
    requestPlatformOwnerOtp,
    requestPlatformOwnerPasswordReset,
    verifyPlatformOwnerOtp,
    signInWithPin,
    signOut,
    updateProfile,
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}
