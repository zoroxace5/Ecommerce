/* ============================================
   SHOPEX - Core App Logic
   Firebase REST API (No SDK)
   ============================================ */

// ─────────────────────────────────────────────
// FIREBASE CONFIG — Replace with your own!
// ─────────────────────────────────────────────
const FIREBASE_CONFIG = {
  apiKey:            "AIzaSyBR-vLISsUB-ZTmE_UAnRQa7V2jcfhgXhw",
  projectId:         "shopex-69f77",
  authDomain:        "shopex-69f77.firebaseapp.com",
};

const FB_API    = `https://identitytoolkit.googleapis.com/v1`;
const FS_API    = `https://firestore.googleapis.com/v1/projects/${FIREBASE_CONFIG.projectId}/databases/(default)/documents`;
const API_KEY   = FIREBASE_CONFIG.apiKey;

// ─────────────────────────────────────────────
// AUTH STATE
// ─────────────────────────────────────────────
const Auth = {
  getUser()  { const u = localStorage.getItem('sx_user');  return u ? JSON.parse(u) : null; },
  getToken() { return localStorage.getItem('sx_token') || null; },
  getRole()  { const u = this.getUser(); return u ? u.role : null; },
  isLoggedIn(){ return !!this.getToken(); },
  isAdmin()  { return this.getRole() === 'admin'; },
  isCustomer(){ return this.getRole() === 'customer'; },

  save(token, user) {
    localStorage.setItem('sx_token', token);
    localStorage.setItem('sx_user',  JSON.stringify(user));
  },

  clear() {
    localStorage.removeItem('sx_token');
    localStorage.removeItem('sx_user');
  },

  // Save intended URL before redirect to login
  setRedirect(url) { sessionStorage.setItem('sx_redirect', url); },
  getRedirect()    { return sessionStorage.getItem('sx_redirect'); },
  clearRedirect()  { sessionStorage.removeItem('sx_redirect'); },
};

// ─────────────────────────────────────────────
// FIREBASE AUTH REST
// ─────────────────────────────────────────────
const FirebaseAuth = {
  async register(email, password) {
    const res = await fetch(
      `${FB_API}/accounts:signUp?key=${API_KEY}`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, returnSecureToken: true }) }
    );
    const data = await res.json();
    if (!res.ok) throw new Error(data.error?.message || 'Registration failed');
    return data; // { idToken, localId, email, ... }
  },

  async login(email, password) {
    const res = await fetch(
      `${FB_API}/accounts:signInWithPassword?key=${API_KEY}`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, returnSecureToken: true }) }
    );
    const data = await res.json();
    if (!res.ok) throw new Error(data.error?.message || 'Login failed');
    return data;
  },

  async refreshToken(refreshToken) {
    const res = await fetch(
      `https://securetoken.googleapis.com/v1/token?key=${API_KEY}`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ grant_type: 'refresh_token', refresh_token: refreshToken }) }
    );
    const data = await res.json();
    if (!res.ok) throw new Error('Token refresh failed');
    return data;
  },
};

// ─────────────────────────────────────────────
// FIRESTORE HELPERS
// ─────────────────────────────────────────────
const FS = {
  // Convert JS value → Firestore field value
  toField(val) {
    if (val === null || val === undefined) return { nullValue: null };
    if (typeof val === 'boolean')  return { booleanValue: val };
    if (typeof val === 'number')   return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
    if (typeof val === 'string')   return { stringValue: val };
    if (Array.isArray(val))        return { arrayValue: { values: val.map(v => this.toField(v)) } };
    if (val instanceof Date)       return { timestampValue: val.toISOString() };
    if (typeof val === 'object')   return { mapValue: { fields: this.toFields(val) } };
    return { stringValue: String(val) };
  },

  toFields(obj) {
    const fields = {};
    for (const [k, v] of Object.entries(obj)) fields[k] = this.toField(v);
    return fields;
  },

  // Convert Firestore document → plain JS object
  fromDoc(doc) {
    if (!doc || !doc.fields) return null;
    const obj = { id: doc.name?.split('/').pop() };
    for (const [k, v] of Object.entries(doc.fields)) obj[k] = this.fromField(v);
    return obj;
  },

  fromField(val) {
    if ('nullValue'      in val) return null;
    if ('booleanValue'   in val) return val.booleanValue;
    if ('integerValue'   in val) return parseInt(val.integerValue);
    if ('doubleValue'    in val) return parseFloat(val.doubleValue);
    if ('stringValue'    in val) return val.stringValue;
    if ('timestampValue' in val) return val.timestampValue;
    if ('arrayValue'     in val) return (val.arrayValue.values || []).map(v => this.fromField(v));
    if ('mapValue'       in val) {
      const obj = {};
      for (const [k, v] of Object.entries(val.mapValue.fields || {})) obj[k] = this.fromField(v);
      return obj;
    }
    return null;
  },

  authHeader() {
    const token = Auth.getToken();
    return token ? { 'Authorization': `Bearer ${token}` } : {};
  },

  async get(path) {
    const res = await fetch(`${FS_API}/${path}`, {
      headers: { ...this.authHeader() }
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error?.message || 'Fetch failed');
    return data;
  },

  async list(collection, pageSize = 100) {
    const res = await fetch(
      `${FS_API}/${collection}?pageSize=${pageSize}`,
      { headers: { ...this.authHeader() } }
    );
    const data = await res.json();
    if (!res.ok) throw new Error(data.error?.message || 'List failed');
    return (data.documents || []).map(d => this.fromDoc(d));
  },

  async set(path, data) {
    const res = await fetch(`${FS_API}/${path}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...this.authHeader() },
      body: JSON.stringify({ fields: this.toFields(data) })
    });
    const result = await res.json();
    if (!res.ok) throw new Error(result.error?.message || 'Set failed');
    return this.fromDoc(result);
  },

  async add(collection, data) {
    const res = await fetch(`${FS_API}/${collection}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...this.authHeader() },
      body: JSON.stringify({ fields: this.toFields(data) })
    });
    const result = await res.json();
    if (!res.ok) throw new Error(result.error?.message || 'Add failed');
    return this.fromDoc(result);
  },

  async delete(path) {
    const res = await fetch(`${FS_API}/${path}`, {
      method: 'DELETE',
      headers: { ...this.authHeader() }
    });
    if (!res.ok) {
      const data = await res.json();
      throw new Error(data.error?.message || 'Delete failed');
    }
    return true;
  },

  async query(collection, filters = [], orderBy = null, limit = 100) {
    const structuredQuery = { from: [{ collectionId: collection }], limit };
    if (filters.length) {
      structuredQuery.where = filters.length === 1 ? filters[0] : {
        compositeFilter: { op: 'AND', filters }
      };
    }
    if (orderBy) structuredQuery.orderBy = [orderBy];

    const res = await fetch(`${FS_API}:runQuery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...this.authHeader() },
      body: JSON.stringify({ structuredQuery })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error?.message || 'Query failed');
    return data.filter(r => r.document).map(r => this.fromDoc(r.document));
  },

  makeFilter(field, op, value) {
    return {
      fieldFilter: {
        field: { fieldPath: field },
        op,
        value: this.toField(value)
      }
    };
  },
};

// ─────────────────────────────────────────────
// USER FUNCTIONS
// ─────────────────────────────────────────────
const UserAPI = {
  async create(uid, data) {
    return await FS.set(`users/${uid}`, data);
  },

  async get(uid) {
    try {
      const doc = await FS.get(`users/${uid}`);
      return FS.fromDoc(doc);
    } catch { return null; }
  },

  async update(uid, data) {
    return await FS.set(`users/${uid}`, data);
  },

  async getAll() {
    return await FS.list('users');
  },

  async setDisabled(uid, disabled) {
    const user = await this.get(uid);
    if (!user) throw new Error('User not found');
    return await FS.set(`users/${uid}`, { ...user, disabled });
  },
};

// ─────────────────────────────────────────────
// PRODUCT FUNCTIONS
// ─────────────────────────────────────────────
const ProductAPI = {
  async getAll() {
    return await FS.list('products');
  },

  async get(id) {
    try {
      const doc = await FS.get(`products/${id}`);
      return FS.fromDoc(doc);
    } catch { return null; }
  },

  async add(data) {
    return await FS.add('products', {
      ...data,
      createdAt: new Date().toISOString(),
      ratings: data.ratings || 0,
      reviewCount: data.reviewCount || 0,
      stock: data.stock || 0,
    });
  },

  async update(id, data) {
    return await FS.set(`products/${id}`, data);
  },

  async delete(id) {
    return await FS.delete(`products/${id}`);
  },

  async updateStock(id, newStock) {
    const product = await this.get(id);
    if (!product) throw new Error('Product not found');
    return await FS.set(`products/${id}`, { ...product, stock: newStock });
  },

  // Client-side search & filter
  filter(products, { search = '', category = '', minPrice = 0, maxPrice = Infinity, sort = '' } = {}) {
    let result = [...products];
    if (search) {
      const q = search.toLowerCase();
      result = result.filter(p =>
        p.name?.toLowerCase().includes(q) ||
        p.category?.toLowerCase().includes(q) ||
        p.brand?.toLowerCase().includes(q) ||
        p.description?.toLowerCase().includes(q)
      );
    }
    if (category && category !== 'All') {
      result = result.filter(p => p.category === category);
    }
    result = result.filter(p => {
      const price = parseFloat(p.price) || 0;
      return price >= minPrice && price <= maxPrice;
    });
    switch (sort) {
      case 'price-asc':    result.sort((a, b) => a.price - b.price); break;
      case 'price-desc':   result.sort((a, b) => b.price - a.price); break;
      case 'rating':       result.sort((a, b) => b.ratings - a.ratings); break;
      case 'newest':       result.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)); break;
      case 'popular':      result.sort((a, b) => b.reviewCount - a.reviewCount); break;
    }
    return result;
  },
};

// ─────────────────────────────────────────────
// CART FUNCTIONS (persisted per user in Firestore)
// ─────────────────────────────────────────────
const CartAPI = {
  _localKey() { return `sx_cart_${Auth.getUser()?.uid || 'guest'}`; },

  // Get cart (from Firestore if logged in, localStorage if guest)
  async get() {
    if (Auth.isLoggedIn()) {
      try {
        const uid = Auth.getUser().uid;
        const doc = await FS.get(`carts/${uid}`);
        const cart = FS.fromDoc(doc);
        return cart?.items || [];
      } catch { return []; }
    } else {
      const local = localStorage.getItem(this._localKey());
      return local ? JSON.parse(local) : [];
    }
  },

  // Save cart to Firestore (logged in) or localStorage (guest)
  async save(items) {
    if (Auth.isLoggedIn()) {
      const uid = Auth.getUser().uid;
      await FS.set(`carts/${uid}`, { items, updatedAt: new Date().toISOString() });
    } else {
      localStorage.setItem(this._localKey(), JSON.stringify(items));
    }
  },

  async add(product, qty = 1) {
    const items = await this.get();
    const existing = items.find(i => i.productId === product.id);
    if (existing) {
      existing.qty = Math.min(existing.qty + qty, product.stock || 99);
    } else {
      items.push({
        productId: product.id,
        name: product.name,
        price: product.price,
        imageUrl: product.imageUrl || product.images?.[0] || '',
        qty,
        stock: product.stock || 99,
      });
    }
    await this.save(items);
    CartAPI.updateBadge(items);
    return items;
  },

  async remove(productId) {
    const items = (await this.get()).filter(i => i.productId !== productId);
    await this.save(items);
    CartAPI.updateBadge(items);
    return items;
  },

  async updateQty(productId, qty) {
    const items = await this.get();
    const item = items.find(i => i.productId === productId);
    if (item) {
      if (qty <= 0) return await this.remove(productId);
      item.qty = qty;
    }
    await this.save(items);
    CartAPI.updateBadge(items);
    return items;
  },

  async clear() {
    await this.save([]);
    CartAPI.updateBadge([]);
  },

  // Merge guest cart into user cart after login
  async mergeGuestCart(uid) {
    const guestKey = `sx_cart_guest`;
    const guestCart = JSON.parse(localStorage.getItem(guestKey) || '[]');
    if (!guestCart.length) return;
    const items = await this.get();
    for (const gItem of guestCart) {
      const existing = items.find(i => i.productId === gItem.productId);
      if (existing) existing.qty += gItem.qty;
      else items.push(gItem);
    }
    await this.save(items);
    localStorage.removeItem(guestKey);
  },

  getTotal(items) {
    return items.reduce((sum, i) => sum + (parseFloat(i.price) * i.qty), 0);
  },

  getCount(items) {
    return items.reduce((sum, i) => sum + i.qty, 0);
  },

  updateBadge(items) {
    const count = this.getCount(items);
    document.querySelectorAll('.cart-count').forEach(el => {
      el.textContent = count;
      el.classList.toggle('hidden', count === 0);
    });
  },
};

// ─────────────────────────────────────────────
// WISHLIST FUNCTIONS
// ─────────────────────────────────────────────
const WishlistAPI = {
  async get() {
    if (!Auth.isLoggedIn()) return [];
    try {
      const uid = Auth.getUser().uid;
      const doc = await FS.get(`wishlists/${uid}`);
      const wish = FS.fromDoc(doc);
      return wish?.items || [];
    } catch { return []; }
  },

  async toggle(product) {
    if (!Auth.isLoggedIn()) return null; // caller handles redirect
    const uid = Auth.getUser().uid;
    const items = await this.get();
    const idx = items.findIndex(i => i.productId === product.id);
    let added;
    if (idx >= 0) {
      items.splice(idx, 1);
      added = false;
    } else {
      items.push({
        productId: product.id,
        name: product.name,
        price: product.price,
        imageUrl: product.imageUrl || product.images?.[0] || '',
      });
      added = true;
    }
    await FS.set(`wishlists/${uid}`, { items, updatedAt: new Date().toISOString() });
    return added;
  },

  async has(productId) {
    const items = await this.get();
    return items.some(i => i.productId === productId);
  },
};

// ─────────────────────────────────────────────
// ORDER FUNCTIONS
// ─────────────────────────────────────────────
const OrderAPI = {
  async place(orderData) {
    const uid = Auth.getUser().uid;
    const order = {
      ...orderData,
      userId: uid,
      status: 'Pending',
      createdAt: new Date().toISOString(),
    };
    const doc = await FS.add('orders', order);
    // Decrement stock for each item
    for (const item of orderData.items) {
      try {
        const product = await ProductAPI.get(item.productId);
        if (product) {
          await ProductAPI.updateStock(item.productId, Math.max(0, product.stock - item.qty));
        }
      } catch (e) { console.warn('Stock update failed', e); }
    }
    await CartAPI.clear();
    return doc;
  },

  async getUserOrders() {
    if (!Auth.isLoggedIn()) return [];
    const uid = Auth.getUser().uid;
    try {
      const all = await FS.list('orders', 200);
      return all.filter(o => o.userId === uid)
                .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    } catch { return []; }
  },

  async get(orderId) {
    try {
      const doc = await FS.get(`orders/${orderId}`);
      return FS.fromDoc(doc);
    } catch { return null; }
  },

  async getAll() {
    return (await FS.list('orders', 500))
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  },

  async updateStatus(orderId, status) {
    const order = await this.get(orderId);
    if (!order) throw new Error('Order not found');
    return await FS.set(`orders/${orderId}`, { ...order, status });
  },

  async cancel(orderId) {
    return await this.updateStatus(orderId, 'Cancelled');
  },

  calcTotals(items, shipping = 0) {
    const subtotal = items.reduce((s, i) => s + parseFloat(i.price) * i.qty, 0);
    const tax      = +(subtotal * 0.18).toFixed(2); // 18% GST
    const total    = +(subtotal + tax + shipping).toFixed(2);
    return { subtotal: +subtotal.toFixed(2), tax, shipping, total };
  },

  freeShippingThreshold: 500,

  getShipping(subtotal) {
    return subtotal >= this.freeShippingThreshold ? 0 : 49;
  },
};

// ─────────────────────────────────────────────
// REVIEW FUNCTIONS
// ─────────────────────────────────────────────
const ReviewAPI = {
  async getForProduct(productId) {
    try {
      const all = await FS.list('reviews', 500);
      return all.filter(r => r.productId === productId)
                .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    } catch { return []; }
  },

  async add(productId, rating, comment) {
    if (!Auth.isLoggedIn()) throw new Error('Login required');
    const user = Auth.getUser();
    const review = {
      productId,
      userId: user.uid,
      userName: user.name || user.email,
      rating,
      comment,
      createdAt: new Date().toISOString(),
    };
    const doc = await FS.add('reviews', review);
    // Update product rating average
    await this._updateProductRating(productId);
    return doc;
  },

  async _updateProductRating(productId) {
    const reviews = await this.getForProduct(productId);
    if (!reviews.length) return;
    const avg = reviews.reduce((s, r) => s + r.rating, 0) / reviews.length;
    const product = await ProductAPI.get(productId);
    if (product) {
      await ProductAPI.update(productId, {
        ...product,
        ratings: +avg.toFixed(1),
        reviewCount: reviews.length,
      });
    }
  },

  async hasReviewed(productId) {
    if (!Auth.isLoggedIn()) return false;
    const uid = Auth.getUser().uid;
    const reviews = await this.getForProduct(productId);
    return reviews.some(r => r.userId === uid);
  },
};

// ─────────────────────────────────────────────
// ROUTE GUARDS
// ─────────────────────────────────────────────
const Guards = {
  // Require customer login — redirect to login if not
  requireCustomer() {
    if (!Auth.isLoggedIn()) {
      Auth.setRedirect(location.href);
      location.href = 'customer-login.html';
      return false;
    }
    if (Auth.isAdmin()) {
      location.href = 'admin.html';
      return false;
    }
    return true;
  },

  // Require admin login
  requireAdmin() {
    if (!Auth.isLoggedIn()) {
      location.href = 'admin-login.html';
      return false;
    }
    if (!Auth.isAdmin()) {
      location.href = 'index.html';
      return false;
    }
    return true;
  },

  // Redirect logged-in users away from auth pages
  redirectIfLoggedIn() {
    if (Auth.isLoggedIn()) {
      location.href = Auth.isAdmin() ? 'admin.html' : 'index.html';
      return true;
    }
    return false;
  },

  // Soft check — require login for action, save intended URL
  requireLoginForAction(returnUrl) {
    if (!Auth.isLoggedIn()) {
      Auth.setRedirect(returnUrl || location.href);
      location.href = 'customer-login.html';
      return false;
    }
    return true;
  },
};

// ─────────────────────────────────────────────
// AUTH FLOWS
// ─────────────────────────────────────────────
const AuthFlow = {
  async register(name, email, password) {
    const fbUser = await FirebaseAuth.register(email, password);
    const userDoc = {
      uid: fbUser.localId,
      name,
      email,
      role: 'customer',
      disabled: false,
      createdAt: new Date().toISOString(),
    };
    await UserAPI.create(fbUser.localId, userDoc);
    Auth.save(fbUser.idToken, { ...userDoc });
    await CartAPI.mergeGuestCart(fbUser.localId);
    return userDoc;
  },

  async loginCustomer(email, password) {
    const fbUser = await FirebaseAuth.login(email, password);
    const userDoc = await UserAPI.get(fbUser.localId);
    if (!userDoc) throw new Error('User profile not found');
    if (userDoc.disabled) throw new Error('Your account has been disabled');
    if (userDoc.role === 'admin') throw new Error('Use the admin login page');
    Auth.save(fbUser.idToken, { ...userDoc, uid: fbUser.localId });
    await CartAPI.mergeGuestCart(fbUser.localId);
    return userDoc;
  },

  async loginAdmin(email, password) {
    const fbUser = await FirebaseAuth.login(email, password);
    const userDoc = await UserAPI.get(fbUser.localId);
    if (!userDoc) throw new Error('Admin profile not found');
    if (userDoc.role !== 'admin') throw new Error('Access denied. Not an admin.');
    Auth.save(fbUser.idToken, { ...userDoc, uid: fbUser.localId });
    return userDoc;
  },

  logout() {
    Auth.clear();
    location.href = 'index.html';
  },

  logoutAdmin() {
    Auth.clear();
    location.href = 'admin-login.html';
  },
};

// ─────────────────────────────────────────────
// UI HELPERS
// ─────────────────────────────────────────────
const UI = {
  // Toast notifications
  toast(message, type = 'info', duration = 3000) {
    let container = document.getElementById('toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toast-container';
      document.body.appendChild(container);
    }
    const icons = { success: '✅', error: '❌', warning: '⚠️', info: 'ℹ️' };
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.innerHTML = `<span>${icons[type] || ''}</span><span>${message}</span>`;
    container.appendChild(toast);
    setTimeout(() => {
      toast.classList.add('hide');
      setTimeout(() => toast.remove(), 300);
    }, duration);
  },

  // Loading overlay
  showLoading() {
    let el = document.getElementById('loading-overlay');
    if (!el) {
      el = document.createElement('div');
      el.id = 'loading-overlay';
      el.className = 'loading-overlay';
      el.innerHTML = '<div class="spinner"></div>';
      document.body.appendChild(el);
    }
    el.classList.remove('hidden');
  },
  hideLoading() {
    const el = document.getElementById('loading-overlay');
    if (el) el.classList.add('hidden');
  },

  // Format currency (INR)
  formatPrice(amount) {
    return `₹${parseFloat(amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;
  },

  // Format date
  formatDate(iso) {
    if (!iso) return '—';
    return new Date(iso).toLocaleDateString('en-IN', {
      day: '2-digit', month: 'short', year: 'numeric'
    });
  },

  // Star string
  stars(rating) {
    const full  = Math.floor(rating);
    const half  = rating % 1 >= 0.5 ? 1 : 0;
    const empty = 5 - full - half;
    return '★'.repeat(full) + (half ? '½' : '') + '☆'.repeat(empty);
  },

  // Render star rating display
  starsHTML(rating, count) {
    return `<span class="stars">${this.stars(rating)}</span>
            <span class="stars-count">${count ? `(${count})` : ''}</span>`;
  },

  // Render product card
  productCard(p, wishlistIds = []) {
    const discount    = p.originalPrice ? Math.round((1 - p.price / p.originalPrice) * 100) : 0;
    const inWishlist  = wishlistIds.includes(p.id);
    const inStock     = p.stock > 0;
    return `
    <div class="product-card" onclick="window.location='product.html?id=${p.id}'">
      <img class="product-card-img"
           src="${p.imageUrl || p.images?.[0] || 'https://placehold.co/200x200?text=No+Image'}"
           alt="${p.name}" loading="lazy">
      <div class="product-card-body">
        <div class="product-card-brand">${p.brand || p.category || ''}</div>
        <div class="product-card-title">${p.name}</div>
        ${UI.starsHTML(p.ratings || 0, p.reviewCount || 0)}
        <div class="product-card-price">
          <span class="price-symbol">₹</span>
          <span class="price-whole">${Math.floor(p.price)}</span>
          ${p.originalPrice ? `
            <span class="price-original ml-4">₹${p.originalPrice}</span>
            <span class="price-discount"> -${discount}%</span>
          ` : ''}
        </div>
        ${inStock ? '<span class="badge badge-instock" style="font-size:10px">In Stock</span>'
                  : '<span class="badge badge-outstock" style="font-size:10px">Out of Stock</span>'}
      </div>
      <div class="product-card-footer">
        <div style="display:flex;gap:6px;align-items:center">
          <button class="btn btn-add-cart btn-sm"
                  style="flex:1;border-radius:4px"
                  onclick="event.stopPropagation(); handleAddToCart('${p.id}')"
                  ${inStock ? '' : 'disabled'}>
            🛒 Add to Cart
          </button>
          <button class="wishlist-btn ${inWishlist ? 'active' : ''}"
                  onclick="event.stopPropagation(); handleWishlist('${p.id}')"
                  title="${inWishlist ? 'Remove from Wishlist' : 'Add to Wishlist'}">
            ${inWishlist ? '❤️' : '🤍'}
          </button>
        </div>
      </div>
    </div>`;
  },

  // Render status badge
  statusBadge(status) {
    const map = {
      'Pending':    'badge-pending',
      'Processing': 'badge-processing',
      'Shipped':    'badge-shipped',
      'Delivered':  'badge-delivered',
      'Cancelled':  'badge-cancelled',
    };
    return `<span class="badge ${map[status] || ''}">${status}</span>`;
  },

  // Modal helpers
  openModal(id)  { document.getElementById(id)?.classList.remove('hidden'); },
  closeModal(id) { document.getElementById(id)?.classList.add('hidden'); },

  // Update header account display
  updateHeader() {
    const user = Auth.getUser();
    const accountBtn = document.getElementById('header-account-btn');
    if (!accountBtn) return;
    if (user) {
      accountBtn.innerHTML = `
        <span class="label">Hello, ${user.name?.split(' ')[0] || 'User'}</span>
        <span class="value">Account ▾</span>`;
    } else {
      accountBtn.innerHTML = `
        <span class="label">Hello, sign in</span>
        <span class="value">Account & Lists ▾</span>`;
    }
  },

  // Truncate text
  truncate(str, n = 60) {
    return str && str.length > n ? str.slice(0, n) + '…' : str || '';
  },
};

// ─────────────────────────────────────────────
// SHARED PAGE INIT
// ─────────────────────────────────────────────
async function initPage() {
  UI.updateHeader();
  // Load cart badge
  try {
    const items = await CartAPI.get();
    CartAPI.updateBadge(items);
  } catch (e) { console.warn('Cart badge init failed', e); }
}

// Account dropdown toggle
function toggleAccountDropdown() {
  const dropdown = document.getElementById('account-dropdown');
  if (!dropdown) return;
  dropdown.classList.toggle('hidden');
}

// Global cart add handler (can be overridden per page)
async function handleAddToCart(productId) {
  if (!Guards.requireLoginForAction(location.href)) return;
  try {
    UI.showLoading();
    const product = await ProductAPI.get(productId);
    if (!product) { UI.toast('Product not found', 'error'); return; }
    if (product.stock <= 0) { UI.toast('Out of stock', 'warning'); return; }
    await CartAPI.add(product);
    UI.toast(`${UI.truncate(product.name, 30)} added to cart!`, 'success');
  } catch (e) {
    UI.toast(e.message || 'Failed to add to cart', 'error');
  } finally {
    UI.hideLoading();
  }
}

// Global wishlist toggle handler
async function handleWishlist(productId) {
  if (!Guards.requireLoginForAction(location.href)) return;
  try {
    const product = await ProductAPI.get(productId);
    const added = await WishlistAPI.toggle(product);
    UI.toast(added ? '❤️ Added to Wishlist' : 'Removed from Wishlist',
             added ? 'success' : 'info');
    // Toggle heart icon if on page
    const btn = document.querySelector(`[onclick*="handleWishlist('${productId}')"]`);
    if (btn) {
      btn.classList.toggle('active', added);
      btn.textContent = added ? '❤️' : '🤍';
    }
  } catch (e) {
    UI.toast(e.message || 'Failed to update wishlist', 'error');
  }
}

// Close dropdowns on outside click
document.addEventListener('click', (e) => {
  const dropdown = document.getElementById('account-dropdown');
  if (dropdown && !dropdown.classList.contains('hidden') &&
      !e.target.closest('#header-account-btn') &&
      !e.target.closest('#account-dropdown')) {
    dropdown.classList.add('hidden');
  }
});

// ─────────────────────────────────────────────
// SEED SAMPLE PRODUCTS (Admin utility)
// ─────────────────────────────────────────────
const SeedData = {
  sampleProducts: [
    {
      name: "Apple iPhone 15 Pro Max 256GB",
      brand: "Apple",
      category: "Electronics",
      price: 134900,
      originalPrice: 159900,
      stock: 25,
      ratings: 4.5,
      reviewCount: 1280,
      imageUrl: "https://images.unsplash.com/photo-1695048133142-1a20484d2569?w=400",
      images: ["https://images.unsplash.com/photo-1695048133142-1a20484d2569?w=400"],
      description: "The most powerful iPhone ever. Featuring A17 Pro chip, titanium design, and the most advanced Pro camera system.",
      specs: { Display: "6.7 inch Super Retina XDR", RAM: "8GB", Storage: "256GB", Battery: "4422mAh" },
    },
    {
      name: "Samsung 65\" 4K QLED Smart TV",
      brand: "Samsung",
      category: "Electronics",
      price: 89999,
      originalPrice: 129999,
      stock: 12,
      ratings: 4.3,
      reviewCount: 456,
      imageUrl: "https://images.unsplash.com/photo-1593359677879-a4bb92f4834c?w=400",
      images: ["https://images.unsplash.com/photo-1593359677879-a4bb92f4834c?w=400"],
      description: "Experience breathtaking 4K QLED picture quality with Quantum HDR and Quantum Processor 4K.",
      specs: { Size: "65 inch", Resolution: "4K UHD", HDR: "Quantum HDR", OS: "Tizen" },
    },
    {
      name: "Nike Air Max 270 Running Shoes",
      brand: "Nike",
      category: "Footwear",
      price: 9995,
      originalPrice: 12995,
      stock: 50,
      ratings: 4.4,
      reviewCount: 2340,
      imageUrl: "https://images.unsplash.com/photo-1542291026-7eec264c27ff?w=400",
      images: ["https://images.unsplash.com/photo-1542291026-7eec264c27ff?w=400"],
      description: "The Nike Air Max 270 delivers unrivaled all-day comfort with Nike's biggest Air unit yet.",
      specs: { Material: "Mesh Upper", Sole: "Rubber", Closure: "Lace-up", Style: "Running" },
    },
    {
      name: "Instant Pot Duo 7-in-1 Electric Pressure Cooker",
      brand: "Instant Pot",
      category: "Kitchen",
      price: 7999,
      originalPrice: 9999,
      stock: 34,
      ratings: 4.6,
      reviewCount: 5670,
      imageUrl: "https://images.unsplash.com/photo-1585515320310-259814833e62?w=400",
      images: ["https://images.unsplash.com/photo-1585515320310-259814833e62?w=400"],
      description: "7-in-1 multi-use programmable cooker: pressure cooker, slow cooker, rice cooker, steamer, sauté, yogurt maker and warmer.",
      specs: { Capacity: "6 Quart", Functions: "7-in-1", Material: "Stainless Steel", Voltage: "1000W" },
    },
    {
      name: "Sony WH-1000XM5 Wireless Headphones",
      brand: "Sony",
      category: "Electronics",
      price: 24990,
      originalPrice: 34990,
      stock: 18,
      ratings: 4.7,
      reviewCount: 890,
      imageUrl: "https://images.unsplash.com/photo-1618366712010-f4ae9c647dcb?w=400",
      images: ["https://images.unsplash.com/photo-1618366712010-f4ae9c647dcb?w=400"],
      description: "Industry-leading noise canceling headphones with 30-hour battery life and exceptional sound quality.",
      specs: { Type: "Over-ear", Connectivity: "Bluetooth 5.2", Battery: "30 hours", ANC: "Yes" },
    },
    {
      name: "Levi's 501 Original Fit Jeans",
      brand: "Levi's",
      category: "Clothing",
      price: 3999,
      originalPrice: 5999,
      stock: 80,
      ratings: 4.2,
      reviewCount: 3400,
      imageUrl: "https://images.unsplash.com/photo-1542272604-787c3835535d?w=400",
      images: ["https://images.unsplash.com/photo-1542272604-787c3835535d?w=400"],
      description: "The original blue jean. Sitting at the waist with a straight leg from hip to ankle.",
      specs: { Fit: "Original", Rise: "Regular", Leg: "Straight", Material: "100% Cotton" },
    },
    {
      name: "The Alchemist by Paulo Coelho",
      brand: "HarperCollins",
      category: "Books",
      price: 299,
      originalPrice: 399,
      stock: 200,
      ratings: 4.8,
      reviewCount: 12500,
      imageUrl: "https://images.unsplash.com/photo-1544947950-fa07a98d237f?w=400",
      images: ["https://images.unsplash.com/photo-1544947950-fa07a98d237f?w=400"],
      description: "A special 25th anniversary edition of the extraordinary international bestseller.",
      specs: { Pages: "208", Language: "English", Publisher: "HarperCollins", Format: "Paperback" },
    },
    {
      name: "Dyson V15 Detect Cordless Vacuum",
      brand: "Dyson",
      category: "Home",
      price: 59900,
      originalPrice: 64900,
      stock: 8,
      ratings: 4.5,
      reviewCount: 340,
      imageUrl: "https://images.unsplash.com/photo-1558618666-fcd25c85cd64?w=400",
      images: ["https://images.unsplash.com/photo-1558618666-fcd25c85cd64?w=400"],
      description: "Intelligently adapts and precisely counts and sizes dust particles to prove deep cleaning.",
      specs: { Motor: "Hyperdymium", Battery: "60 min", Bin: "0.76L", Weight: "3.1kg" },
    },
  ],

  async seed() {
    if (!Auth.isAdmin()) throw new Error('Admin access required');
    for (const p of this.sampleProducts) {
      await ProductAPI.add(p);
    }
    return this.sampleProducts.length;
  },
};

// ─────────────────────────────────────────────
// EXPORT (for modules) / Global access
// ─────────────────────────────────────────────
window.Auth       = Auth;
window.AuthFlow   = AuthFlow;
window.Guards     = Guards;
window.UI         = UI;
window.ProductAPI = ProductAPI;
window.CartAPI    = CartAPI;
window.WishlistAPI= WishlistAPI;
window.OrderAPI   = OrderAPI;
window.ReviewAPI  = ReviewAPI;
window.UserAPI    = UserAPI;
window.SeedData   = SeedData;
window.FS         = FS;
window.initPage   = initPage;
window.handleAddToCart = handleAddToCart;
window.handleWishlist  = handleWishlist;
window.toggleAccountDropdown = toggleAccountDropdown;
