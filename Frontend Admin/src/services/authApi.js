const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api/v1'

async function parseJson(response) {
  try {
    return await response.json()
  } catch {
    return null
  }
}

async function request(path, options = {}) {
  const { headers, ...rest } = options
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...rest,
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
  })

  const payload = await parseJson(response)

  if (!response.ok) {
    const details = Array.isArray(payload?.errors) ? payload.errors : null
    const message = details?.length
      ? details.join('. ')
      : payload?.message || 'Request failed'
    const error = new Error(message)
    error.status = response.status
    error.details = details
    error.code = payload?.code || null
    throw error
  }

  return payload
}

export async function loginApi({ email, password }) {
  return request('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  })
}

export async function googleLoginApi({ idToken }) {
  return request('/auth/google', {
    method: 'POST',
    body: JSON.stringify({ idToken }),
  })
}

export async function verifyLoginOtpApi({ challenge_token, code, email }) {
  return request('/auth/login/verify-otp', {
    method: 'POST',
    body: JSON.stringify({ challenge_token, code, email }),
  })
}

export async function resendLoginOtpApi({ challenge_token }) {
  return request('/auth/otp/send', {
    method: 'POST',
    body: JSON.stringify({
      purpose: 'login',
      challenge_token,
    }),
  })
}

export async function fetchAuthFeaturesApi() {
  const response = await request('/auth/features')
  return (
    response?.data || {
      payment_otp_enabled: true,
      login_otp_enabled: true,
      admin_action_otp_enabled: true,
      participant_join_otp_enabled: true,
      google_auth_enabled: false,
    }
  )
}

export async function forgotPasswordApi({ email }) {
  return request('/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify({ email }),
  })
}

export async function changePasswordApi({ currentPassword, newPassword }, accessToken) {
  if (!newPassword) {
    throw new Error('New password is required')
  }

  const body = { new_password: newPassword }
  if (currentPassword) {
    body.current_password = currentPassword
  }

  return request('/auth/change-password', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(body),
  })
}

export async function meApi(accessToken) {
  return request('/auth/me', {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  })
}

export async function refreshApi(refreshToken) {
  return request('/auth/refresh', {
    method: 'POST',
    body: JSON.stringify({ refresh_token: refreshToken }),
  })
}

export async function setHintsCompletedApi(accessToken, completed) {
  return request('/auth/hints-completed', {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ completed: Boolean(completed) }),
  })
}

export async function updatePreferencesApi(accessToken, { locale, timezone }) {
  const body = {}
  if (locale !== undefined) body.locale = locale
  if (timezone !== undefined) body.timezone = timezone
  return request('/auth/preferences', {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(body),
  })
}

export async function verifyEmailApi(token) {
  return request('/auth/verify-email', {
    method: 'POST',
    body: JSON.stringify({ token }),
  })
}

export async function resendEmailVerificationApi(accessToken) {
  return request('/auth/resend-email-verification', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({}),
  })
}
