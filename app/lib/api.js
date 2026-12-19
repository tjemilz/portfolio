/**
 * Centralized API client for backend communication.
 * Handles HttpOnly cookie authentication, concurrency-safe token refresh, and common API patterns.
 */

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || '';
const MEDIA_URL = process.env.NEXT_PUBLIC_MEDIA_URL || '/media';

// Refresh Mutex State
let isRefreshing = false;
let refreshSubscribers = [];

function subscribeTokenRefresh(cb) {
  refreshSubscribers.push(cb);
}

function onRefreshed(error) {
  refreshSubscribers.forEach((cb) => cb(error));
  refreshSubscribers = [];
}

/**
 * Store user metadata (non-sensitive profile info only, no tokens)
 */
function setUser(user) {
  if (typeof window === 'undefined') return;
  localStorage.setItem('user', JSON.stringify(user));
}

/**
 * Get stored user profile
 */
function getUser() {
  if (typeof window === 'undefined') return null;
  const user = localStorage.getItem('user');
  try {
    return user ? JSON.parse(user) : null;
  } catch {
    return null;
  }
}

/**
 * Clear cached user data
 */
function clearUser() {
  if (typeof window === 'undefined') return;
  localStorage.removeItem('user');
}

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
let csrfPromise = null;

function readCookie(name) {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

/**
 * Returns the CSRF token (double-submit cookie), fetching it once if missing.
 */
async function getCsrfToken() {
  const existing = readCookie('csrftoken');
  if (existing) return existing;
  if (!csrfPromise) {
    csrfPromise = fetch(`${API_BASE_URL}/api/auth/csrf/`, { credentials: 'include' })
      .finally(() => { csrfPromise = null; });
  }
  await csrfPromise;
  return readCookie('csrftoken');
}

/**
 * Low-level request: same-origin credentials, JSON by default, CSRF header on unsafe methods.
 */
async function rawFetch(url, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const headers = { ...options.headers };
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  if (options.body && !isFormData && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (UNSAFE_METHODS.has(method)) {
    const token = await getCsrfToken();
    if (token) headers['X-CSRFToken'] = token;
  }
  return fetch(url, { ...options, method, headers, credentials: 'include' });
}

/**
 * Attempt to refresh the access token via secure HttpOnly cookie
 */
async function refreshAccessToken() {
  const response = await rawFetch(`${API_BASE_URL}/api/auth/refresh/`, { method: 'POST' });
  if (!response.ok) {
    clearUser();
    throw new Error('Token refresh failed');
  }
  return response.json();
}

const AUTH_ENDPOINTS = ['/api/auth/login', '/api/auth/refresh', '/api/auth/logout', '/api/auth/mfa/'];

/**
 * Main fetch wrapper: credentials, CSRF and single-flight token refresh on 401.
 * Every call to the Django API must go through here.
 */
export async function apiFetch(endpoint, options = {}) {
  const url = endpoint.startsWith('http') ? endpoint : `${API_BASE_URL}${endpoint}`;
  let response = await rawFetch(url, options);

  const isAuthEndpoint = AUTH_ENDPOINTS.some((p) => endpoint.includes(p));
  if (response.status === 401 && !isAuthEndpoint) {
    if (!isRefreshing) {
      isRefreshing = true;
      try {
        await refreshAccessToken();
        isRefreshing = false;
        onRefreshed(null);
      } catch {
        isRefreshing = false;
        const err = new Error('Session expired. Please login again.');
        onRefreshed(err);
        clearUser();
        return response;
      }
    } else {
      try {
        await new Promise((resolve, reject) => {
          subscribeTokenRefresh((err) => (err ? reject(err) : resolve()));
        });
      } catch {
        return response;
      }
    }
    response = await rawFetch(url, options);
  }

  return response;
}

/**
 * Fetches every page of a paginated DRF list (admin screens need complete lists).
 * Follows `next` as a same-origin relative path; capped to avoid runaway loops.
 */
export async function fetchAll(endpoint, { maxPages = 100 } = {}) {
  const separator = endpoint.includes('?') ? '&' : '?';
  let next = `${endpoint}${separator}page_size=100`;
  const items = [];
  for (let page = 0; next && page < maxPages; page += 1) {
    const response = await apiFetch(next);
    if (!response.ok) {
      const error = new Error(`HTTP ${response.status}`);
      error.status = response.status;
      throw error;
    }
    const data = await response.json();
    if (Array.isArray(data)) return data;
    items.push(...(data.results || []));
    if (!data.next) break;
    const url = new URL(data.next, window.location.origin);
    next = `${url.pathname}${url.search}`;
  }
  return items;
}

/**
 * Extracts a readable message from a DRF error response.
 */
export async function errorMessage(response, fallback = 'Une erreur est survenue') {
  try {
    const data = await response.json();
    if (typeof data === 'string') return data;
    const first = data.detail || data.error || Object.values(data)[0];
    return Array.isArray(first) ? first.join(' ') : (first || fallback);
  } catch {
    return fallback;
  }
}

// ============================================
// Authentication API
// ============================================

export const authApi = {
  /**
   * Login user with username and password (sets HttpOnly cookies)
   */
  async login(username, password) {
    const response = await apiFetch('/api/auth/login/', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.detail || error.error || 'Login failed');
    }

    // Admins receive an MFA ticket instead of a session at this step
    const data = await response.json();
    if (data.user) setUser(data.user);
    return data;
  },

  /**
   * MFA steps (admins): verify a code, or enrol (setup -> confirm)
   */
  async mfa(step, payload) {
    const response = await apiFetch(`/api/auth/mfa/${step}/`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.detail || data.error || 'Vérification impossible');
    }
    if (data.user) setUser(data.user);
    return data;
  },

  async regenerateRecoveryCodes(code) {
    const response = await apiFetch('/api/auth/mfa/recovery-codes/', {
      method: 'POST',
      body: JSON.stringify({ code }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.detail || data.error || 'Code invalide');
    return data;
  },

  async getRecoveryCodesStatus() {
    const response = await apiFetch('/api/auth/mfa/recovery-codes/');
    if (!response.ok) throw new Error('Statut indisponible');
    return response.json();
  },

  /**
   * Revoke every session of the current user (all devices)
   */
  async logoutAll() {
    const response = await apiFetch('/api/auth/logout-all/', { method: 'POST' });
    clearUser();
    if (!response.ok) throw new Error('Impossible de fermer les sessions');
    return response.json();
  },

  /**
   * Logout current user (clears server cookies and local state)
   */
  async logout() {
    try {
      await apiFetch('/api/auth/logout/', { method: 'POST' });
    } finally {
      clearUser();
    }
  },

  /**
   * Get current authenticated user profile
   */
  async getMe() {
    const response = await apiFetch('/api/auth/me/');
    if (!response.ok) {
      clearUser();
      throw new Error('Failed to get user info');
    }
    const data = await response.json();
    setUser(data);
    return data;
  },

  /**
   * Accept an invitation and activate account
   */
  async acceptInvitation(invitationData) {
    const response = await apiFetch('/api/auth/accept-invitation/', {
      method: 'POST',
      body: JSON.stringify(invitationData),
    });

    if (!response.ok) {
      let message = 'Échec de l\'activation de l\'invitation';
      try {
        const error = await response.json();
        message = error.detail || error.error || (error.password ? error.password[0] : null) || (error.non_field_errors ? error.non_field_errors[0] : null) || (error.password_confirm ? error.password_confirm[0] : null) || (typeof error === 'string' ? error : message);
      } catch (e) {}
      throw new Error(message);
    }

    const data = await response.json();
    if (data.user) {
      setUser(data.user);
    }
    return data;
  },

  /**
   * Change password
   */
  async changePassword(oldPassword, newPassword, newPasswordConfirm) {
    const response = await apiFetch('/api/auth/change-password/', {
      method: 'POST',
      body: JSON.stringify({
        old_password: oldPassword,
        new_password: newPassword,
        new_password_confirm: newPasswordConfirm,
      }),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      const fieldError = error.old_password || error.new_password || error.new_password_confirm;
      throw new Error(error.detail || (Array.isArray(fieldError) ? fieldError.join(' ') : fieldError) || 'Échec du changement de mot de passe');
    }

    return response.json();
  },

  /**
   * Check if user is authenticated locally
   */
  isAuthenticated() {
    return !!getUser();
  },

  /**
   * Get current user from storage
   */
  getCurrentUser() {
    return getUser();
  },
};

// ============================================
// Galleries API
// ============================================

export const galleriesApi = {
  /**
   * Get all accessible galleries
   */
  async getAll(params = {}) {
    const searchParams = new URLSearchParams();
    if (params.type) searchParams.append('type', params.type);
    if (params.visibility) searchParams.append('visibility', params.visibility);
    if (params.page) searchParams.append('page', params.page);

    const query = searchParams.toString();
    const response = await apiFetch(`/api/galleries/${query ? `?${query}` : ''}`);

    if (!response.ok) {
      throw new Error('Failed to fetch galleries');
    }

    return response.json();
  },

  /**
   * Get public galleries grouped by type
   */
  async getPublic() {
    const response = await apiFetch('/api/galleries/public/');
    if (!response.ok) {
      throw new Error('Failed to fetch public galleries');
    }
    return response.json();
  },

  /**
   * Get a single gallery by slug
   */
  async getBySlug(slug) {
    const response = await apiFetch(`/api/galleries/${slug}/`);
    if (!response.ok) {
      if (response.status === 404) {
        throw new Error('Gallery not found');
      }
      throw new Error('Failed to fetch gallery');
    }
    return response.json();
  },

  /**
   * Get images for a gallery
   */
  async getImages(slug) {
    const response = await apiFetch(`/api/galleries/${slug}/images/`);
    if (!response.ok) {
      throw new Error('Failed to fetch gallery images');
    }
    return response.json();
  },

  /**
   * Create a new gallery (admin only)
   */
  async create(galleryData) {
    const response = await apiFetch('/api/galleries/', {
      method: 'POST',
      body: JSON.stringify(galleryData),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.detail || 'Failed to create gallery');
    }

    return response.json();
  },

  /**
   * Update a gallery (admin only)
   */
  async update(slug, galleryData) {
    const response = await apiFetch(`/api/galleries/${slug}/`, {
      method: 'PATCH',
      body: JSON.stringify(galleryData),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.detail || 'Failed to update gallery');
    }

    return response.json();
  },

  /**
   * Delete a gallery (admin only)
   */
  async delete(slug) {
    const response = await apiFetch(`/api/galleries/${slug}/`, {
      method: 'DELETE',
    });

    if (!response.ok) {
      throw new Error('Failed to delete gallery');
    }
  },

  /**
   * Get galleries configured for top navigation bar (ultra lightweight)
   */
  async getNavbar() {
    const response = await apiFetch('/api/galleries/navbar/');
    if (!response.ok) {
      throw new Error('Failed to fetch navbar galleries');
    }
    return response.json();
  },

  /**
   * Get featured galleries
   */
  async getFeatured() {
    const response = await apiFetch('/api/galleries/featured/');
    if (!response.ok) {
      throw new Error('Failed to fetch featured galleries');
    }
    return response.json();
  },

  /**
   * Toggle featured status for a gallery (admin only)
   */
  async toggleFeatured(slug) {
    const response = await apiFetch(`/api/galleries/${slug}/toggle_featured/`, {
      method: 'POST',
    });
    if (!response.ok) {
      throw new Error('Failed to toggle featured status');
    }
    return response.json();
  },

  /**
   * Toggle top navbar visibility for a gallery (admin only)
   */
  async toggleNavbar(slug) {
    const response = await apiFetch(`/api/galleries/${slug}/toggle_navbar/`, {
      method: 'POST',
    });
    if (!response.ok) {
      throw new Error('Failed to toggle navbar visibility');
    }
    return response.json();
  },
};

// ============================================
// Images API
// ============================================

export const imagesApi = {
  /**
   * Get all accessible images
   */
  async getAll(params = {}) {
    const query = new URLSearchParams(params).toString();
    const response = await apiFetch(`/api/galleries/images/${query ? `?${query}` : ''}`);
    if (!response.ok) {
      throw new Error('Failed to fetch images');
    }
    return response.json();
  },

  /**
   * Get a single image
   */
  async getById(id) {
    const response = await apiFetch(`/api/galleries/images/${id}/`);
    if (!response.ok) {
      throw new Error('Failed to fetch image');
    }
    return response.json();
  },

  /**
   * Upload an image (admin only)
   */
  async upload(galleryId, imageFile, metadata = {}) {
    const formData = new FormData();
    if (galleryId) formData.append('gallery_ids', galleryId);
    formData.append('file', imageFile);
    if (metadata.title) formData.append('title', metadata.title);

    const response = await apiFetch('/api/galleries/images/', {
      method: 'POST',
      body: formData,
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.detail || 'Failed to upload image');
    }

    return response.json();
  },

  /**
   * Update image details
   */
  async update(id, data) {
    const response = await apiFetch(`/api/galleries/images/${id}/`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
    return response.json();
  },

  /**
   * Delete an image (admin only)
   */
  async delete(id) {
    const response = await apiFetch(`/api/galleries/images/${id}/`, {
      method: 'DELETE',
    });

    if (!response.ok) {
      throw new Error('Failed to delete image');
    }
  },

  /**
   * Get secure download/preview URL for an image
   */
  getDownloadUrl(id) {
    return `${API_BASE_URL}/api/media/secure/${id}/`;
  },

  /**
   * Download multiple images as a ZIP file
   */
  async downloadMultiple(imageIds) {
    const response = await apiFetch('/api/galleries/images/download_multiple/', {
      method: 'POST',
      body: JSON.stringify({ image_ids: imageIds }),
    });

    if (!response.ok) {
      let errorMessage = 'Failed to download images';
      try {
        const error = await response.json();
        errorMessage = error.error || error.detail || errorMessage;
      } catch {
        errorMessage = `HTTP ${response.status}: ${response.statusText}`;
      }
      throw new Error(errorMessage);
    }

    return response.blob();
  },
};

// ============================================
// Named and Default Exports
// ============================================

export const { login, logout, getCurrentUser, changePassword } = authApi;
export const {
  getAll: getGalleries,
  getPublic: getPublicGalleries,
  getBySlug: getGalleryDetails,
  getImages: getGalleryImages,
  create: createGallery,
  update: updateGallery,
  delete: deleteGallery,
} = galleriesApi;
export const {
  getAll: getAllImages,
  getById: getImage,
  update: updateImage,
  getDownloadUrl,
  downloadMultiple,
} = imagesApi;

export { API_BASE_URL, MEDIA_URL };

export function getMediaUrl(path) {
  if (!path) return null;
  if (path.startsWith('http')) return path;
  return `${MEDIA_URL}/${path.replace(/^\//, '')}`;
}
