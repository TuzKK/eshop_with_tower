// auth.js - 修复版本
// Authentication DOM elements
const authElements = {
    loginBtn: document.getElementById('login-btn'),
    registerBtn: document.getElementById('register-btn'),
    logoutBtn: document.getElementById('logout-btn'),
    userInfo: document.getElementById('user-info'),
    usernameSpan: document.getElementById('username')
};

// Show login modal - 确保函数可以全局访问
window.showLoginModal = function() {
    const modal = createModal('Login', `
        <form id="login-form">
            <div class="form-group">
                <label for="login-email">Email or Username</label>
                <input type="text" id="login-email" placeholder="Email or username" required>
            </div>
            <div class="form-group">
                <label for="login-password">Password</label>
                <div class="password-input-container">
                    <input type="password" id="login-password" required>
                    <i class="fas fa-eye toggle-password" data-target="login-password"></i>
                </div>
            </div>
            <button type="submit" class="btn btn-primary">Login</button>
        </form>
        <div class="auth-switch">
            Don't have an account? <a href="#" id="switch-to-register">Register Now</a>
        </div>
    `);
    
    modal.querySelector('#login-form').addEventListener('submit', handleLogin);
    
    // Switch to register modal
    const switchLink = modal.querySelector('#switch-to-register');
    if (switchLink) {
        switchLink.addEventListener('click', (e) => {
            e.preventDefault();
            showRegisterModal();
        });
    }

    // Setup password toggle
    setupPasswordToggle(modal);
}

// Show register modal
window.showRegisterModal = function() {
    const modal = createModal('Register', `
        <form id="register-form">
            <div class="form-group">
                <label for="register-name">Full Name</label>
                <input type="text" id="register-name" required>
            </div>
            <div class="form-group">
                <label for="register-email">Email Address</label>
                <input type="email" id="register-email" required>
            </div>
            <div class="form-group">
                <label for="register-password">Password</label>
                <div class="password-input-container">
                    <input type="password" id="register-password" required>
                    <i class="fas fa-eye toggle-password" data-target="register-password"></i>
                </div>
            </div>
            <div class="form-group">
                <label for="register-address">Shipping Address</label>
                <textarea id="register-address" rows="3" required></textarea>
            </div>
            <button type="submit" class="btn btn-primary">Register</button>
        </form>
    `);
    
    modal.querySelector('#register-form').addEventListener('submit', handleRegister);
    
    // Setup password toggle
    setupPasswordToggle(modal);
}

// Setup password visibility toggle
function setupPasswordToggle(modal) {
    const toggleBtns = modal.querySelectorAll('.toggle-password');
    toggleBtns.forEach(btn => {
        btn.addEventListener('click', function() {
            const targetId = this.getAttribute('data-target');
            const passwordInput = document.getElementById(targetId);
            
            if (passwordInput.type === 'password') {
                passwordInput.type = 'text';
                this.classList.remove('fa-eye');
                this.classList.add('fa-eye-slash');
            } else {
                passwordInput.type = 'password';
                this.classList.remove('fa-eye-slash');
                this.classList.add('fa-eye');
            }
        });
    });
}

// Setup authentication event listeners
function setupAuthListeners() {
    if (authElements.loginBtn) {
        authElements.loginBtn.addEventListener('click', showLoginModal);
    }
    
    if (authElements.registerBtn) {
        authElements.registerBtn.addEventListener('click', showRegisterModal);
    }
    
    if (authElements.logoutBtn) {
        authElements.logoutBtn.addEventListener('click', logout);
    }
}

async function handleLogin(e) {
    e.preventDefault();
    const email = document.getElementById('login-email').value;
    const password = document.getElementById('login-password').value;
    
    if (!email || !password) {
        alert('Please fill in all fields!');
        return;
    }

    try {
        const response = await fetch('/api/login/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: email, password: password })
        });

        const data = await response.json();

        if (response.ok) {
            // 1. Persist Credentials
            try {
                localStorage.setItem('token', data.token);
                localStorage.setItem('username', data.name || data.username);
            } catch (e) {}
            window.__authToken = data.token;
            
            // 2. Update Global State — include address for checkout (A11)
            appState.currentUser = { 
                id: data.user_id, 
                name: data.name || data.username, 
                token: data.token,
                address: data.address || ''
            };
            try {
                if (!appState.currentUser.address) {
                    const meResp = await fetch('/api/me/');
                    if (meResp.ok) {
                        const me = await meResp.json();
                        appState.currentUser.address = me.address || '';
                    }
                }
            } catch (e) {}
            
            // 3. Sync Cart from Django Database
            if (window.syncCartWithServer) {
                await window.syncCartWithServer();
            }

            // 4. Save state to browser storage
            if (window.saveStateToStorage) {
                window.saveStateToStorage();
            }

            // 5. Update UI
            updateUserDisplay();
            closeModal();
            
            // 6. Start AI Ranking sync
            if (window.startAiRanking) {
                window.startAiRanking();
            }
            
            alert('Login successful!');
        } else {
            alert(data.error || 'Login failed: Invalid credentials.');
        }
    } catch (error) {
        console.error('Connection error:', error);
        alert('Could not connect to the server.');
    }
}

// Handle registration
async function handleRegister(e) {
    e.preventDefault();
    
    const name = document.getElementById('register-name').value;
    const email = document.getElementById('register-email').value;
    const password = document.getElementById('register-password').value;
    const address = document.getElementById('register-address').value;
    
    if (name && email && password && address) {
        try {
            const response = await fetch('/api/register/', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ 
                    username: email,
                    full_name: name,
                    email: email,
                    password: password,
                    address: address,
                    is_customer: true
                })
            });
            
            const data = await response.json();
            
            if (response.ok) {
                // Backend returns: { token, user_id, username, is_customer, is_vendor }
                try {
                    localStorage.setItem('token', data.token);
                    localStorage.setItem('username', data.name || data.username);
                } catch (e) {}
                window.__authToken = data.token;

                appState.currentUser = {
                    id: data.user_id,
                    name: data.name || data.username,
                token: data.token,
                address: address
                };
            try {
                localStorage.setItem('currentUser', JSON.stringify(appState.currentUser));
            } catch (e) {}
                
                if (window.saveStateToStorage) saveStateToStorage();
                updateUserDisplay();
                if (window.updateCartDisplay) updateCartDisplay();
                if (window.updateUI) updateUI();
                
                closeModal();
                alert('Registration successful! You are now logged in.');
            } else {
                alert(data.error || 'Registration failed');
            }
        } catch (error) {
            console.error('Registration error:', error);
            alert('An error occurred during registration');
        }
    } else {
        alert('Please fill in all fields!');
    }
}

// Logout
function logout() {
    appState.currentUser = null;
    appState.cart = [];
    appState.orders = [];
    window.__authToken = null;

    // Stop cart auto-sync
    if (window.stopCartAutoSync) {
        window.stopCartAutoSync();
    }
    
    // Stop AI ranking sync
    if (window.stopAiRanking) {
        window.stopAiRanking();
    }

    // MUST clear these so session isn't restored on refresh (causes "Welcome, undefined")
    try {
        localStorage.removeItem('token');
        localStorage.removeItem('username');
        localStorage.removeItem('currentUser');
        localStorage.removeItem('cart');
        localStorage.removeItem('orders');
    } catch (e) {}

    updateUserDisplay();
    updateCartDisplay();
    updateUI();
    alert('Logged out successfully!');
}

// Update user display status
function updateUserDisplay() {
    if (!authElements.loginBtn || !authElements.registerBtn || !authElements.userInfo) return;
    
    if (appState.currentUser) {
        authElements.loginBtn.style.display = 'none';
        authElements.registerBtn.style.display = 'none';
        authElements.userInfo.style.display = 'flex';
        if (authElements.usernameSpan) {
            authElements.usernameSpan.textContent = 'Welcome, ' + appState.currentUser.name;
        }
    } else {
        authElements.loginBtn.style.display = 'inline-block';
        authElements.registerBtn.style.display = 'inline-block';
        authElements.userInfo.style.display = 'none';
    }
}

// Create modal (reusable function)
window.createModal = function(title, content) {
    const modalContainer = document.getElementById('modal-container');
    
    const modal = document.createElement('div');
    modal.className = 'modal';
    modal.innerHTML = `
        <div class="modal-content">
            <div class="modal-header">
                <h3>${title}</h3>
                <button class="close-btn close-modal-btn"><i class="fas fa-times"></i></button>
            </div>
            <div class="modal-body">
                ${content}
            </div>
        </div>
    `;
    
    modalContainer.innerHTML = '';
    modalContainer.appendChild(modal);
    
    // Add close event
    modal.querySelector('.close-modal-btn').addEventListener('click', closeModal);
    
    // Close modal when clicking outside
    modal.addEventListener('click', (e) => {
        if (e.target === modal) {
            closeModal();
        }
    });
    
    return modal;
}

// Close modal
window.closeModal = function() {
    const modalContainer = document.getElementById('modal-container');
    modalContainer.innerHTML = '';
}

// Initialize auth module
document.addEventListener('DOMContentLoaded', () => {
    setupAuthListeners();
    // Override the shim in main.js with the real API-backed version
    window._authShowLoginModal = window.showLoginModal;
    window.showLoginModal = window._authShowLoginModal;
});
