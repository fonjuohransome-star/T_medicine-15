const registrationForm = document.querySelector('.reg-form')
const registrationMessage = document.getElementById('registration-message')

registrationForm.addEventListener('submit', async (event) => {
  event.preventDefault()

  const password = document.getElementById('password').value
  const confirmPassword = document.getElementById('confirm_password').value

  if (password !== confirmPassword) {
    registrationMessage.textContent = 'Passwords do not match.'
    registrationMessage.style.color = 'red'
    return
  }

  if (password.length < 6) {
    registrationMessage.textContent = 'Password must be at least 6 characters.'
    registrationMessage.style.color = 'red'
    return
  }

  registrationMessage.textContent = 'Creating your account...'
  registrationMessage.style.color = ''

  const formData = new FormData(registrationForm)
  const role = document.querySelector('input[name="role"]:checked')?.value || 'patient'
  formData.set('role', role)

  try {
    const response = await fetch('/api/register', {
      method: 'POST',
      body: formData,
    })

    const data = await response.json()

    if (!response.ok) {
      registrationMessage.textContent = data.error || 'Registration failed.'
      registrationMessage.style.color = 'red'
      return
    }

    // ── Save user info and token to localStorage ─────────
    localStorage.setItem('user', JSON.stringify({
      id: data.user.id,
      username: data.user.username,
      email: data.user.email,
      role: data.user.role
    }))
    localStorage.setItem('token', data.token)

    registrationMessage.textContent = '✅ Registration successful! Redirecting...'
    registrationMessage.style.color = 'green'

    // ── Redirect both roles to dashboard ─────────────────
    setTimeout(() => {
      window.location.href = 'dashboard.html'
    }, 1200)

  } catch (error) {
    console.error(error)
    registrationMessage.textContent = '❌ Unable to connect to the server.'
    registrationMessage.style.color = 'red'
  }
})