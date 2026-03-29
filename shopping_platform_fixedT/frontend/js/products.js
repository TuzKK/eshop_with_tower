function addAdminLink() {
    const adminLink = document.createElement('a');
    // Change 'admin/index.html' to the URL defined in your urls.py
    adminLink.href = '/my-admin/'; 
    adminLink.className = 'admin-link';
    adminLink.innerHTML = '<i class="fas fa-cogs"></i> Admin Panel';
    document.body.appendChild(adminLink);
}

// Initialize products module
document.addEventListener('DOMContentLoaded', () => {
    addAdminLink();
});