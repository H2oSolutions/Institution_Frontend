// api.js — every page talks to the server through these functions.
//   apiGet(url, true)                       apiPost(url, body, true)     apiPut(url, body, true)
//   apiDelete(url, true, extraHeaders)      apiPostFormData(url, formData, true)
// "true" = send the login. They return the server's answer, or throw an Error whose message can be shown to the
// person. The error also carries .status (404, 409 ...), .code (the server's short code) and .data (the whole answer).

// Get auth token from localStorage
function getAuthToken() {
    return localStorage.getItem('token');
}

// Check if token is expired (basic check; the server checks it properly)
function isTokenExpired(token) {
    if (!token) return true;
    try {
        const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
        const payload = JSON.parse(atob(part));
        return Date.now() >= payload.exp * 1000;
    } catch (error) {
        console.error('Error checking token expiry:', error);
        return true; // Assume expired if error
    }
}

// The login is no longer valid: say so and go to the login page
function handleAuthError(error) {
    if (error.message.includes('Unauthorized') ||
        error.message.includes('401') ||
        error.message.includes('Token expired') || error.status === 401) {

        localStorage.removeItem('token');
        localStorage.removeItem('userType');
        localStorage.removeItem('institutionCode');
        localStorage.removeItem('loginId');

        const errorDiv = document.getElementById('error-message');
        if (errorDiv) {
            errorDiv.textContent = 'Session expired. Please login again.';
            errorDiv.style.display = 'block';
        }
        setTimeout(() => { window.location.href = 'login.html'; }, 2000);
        return true;
    }
    return false;
}

// What a person should read for an answer that is not OK
function apiErrorText(status, data) {
    const said = data && typeof data.message === 'string' ? data.message.trim() : '';
    if (status === 401) return said || 'Unauthorized. Please login again.';
    if (status === 403) return said || 'Access denied';
    if (status === 404) return said || 'Resource not found';
    if (status === 413) return said || 'File too large. Please upload a smaller file.';
    if (status === 429) return said || 'Too many requests. Please try again later.';
    if (status >= 500) {
        // a clear sentence is shown; database and program errors are not
        const technical = !said || said.length > 200 || /^(internal )?server error\.?$/i.test(said)
            || /E11000|Cast to |validation failed|is not defined|undefined|is not a function|ECONN|ETIMEDOUT|Mongo/i.test(said);
        return technical ? 'Server error. Please try again later.' : said;
    }
    return said || `Request failed with status ${status}`;
}

async function apiRequest(method, url, { body, formData, headers = {}, requiresAuth = false } = {}) {
    const send = { ...headers };
    if (!formData) send['Content-Type'] = 'application/json';   // for FormData the browser sets it, with the boundary

    if (requiresAuth) {
        const token = getAuthToken();
        if (!token) throw new Error('No authentication token found. Please login again.');
        if (isTokenExpired(token)) {
            const error = new Error('Token expired. Please login again.');
            handleAuthError(error);
            throw error;
        }
        send['Authorization'] = `Bearer ${token}`;
    }

    try {
        const response = await fetch(url, {
            method,
            headers: send,
            body: formData || (body === undefined ? undefined : JSON.stringify(body)),
            credentials: 'include'
        });

        const contentType = response.headers.get('content-type');
        if (!contentType || !contentType.includes('application/json')) {
            // the free server answers with its own page while it wakes up or restarts
            const error = new Error(response.status >= 500
                ? 'The server is starting. Please wait a minute and try again.'
                : 'Server returned non-JSON response');
            error.status = response.status;
            throw error;
        }

        const data = await response.json();
        if (!response.ok) {
            const error = new Error(apiErrorText(response.status, data));
            error.status = response.status;
            error.code = data.code;
            error.data = data;
            if (response.status === 401) handleAuthError(error);
            throw error;
        }
        return data;

    } catch (error) {
        console.error(`❌ API ${method} ${url}:`, error);
        if (error.name === 'TypeError' && /fetch|network|load failed/i.test(error.message)) {
            throw new Error('Network error. Please check your internet connection.');
        }
        throw error;
    }
}

async function apiGet(endpoint, requiresAuth = false) {
    return apiRequest('GET', endpoint, { requiresAuth });
}

async function apiPost(endpoint, body, requiresAuth = false) {
    return apiRequest('POST', endpoint, { body, requiresAuth });
}

async function apiPut(endpoint, body, requiresAuth = false) {
    return apiRequest('PUT', endpoint, { body, requiresAuth });
}

async function apiDelete(endpoint, requiresAuth = false, extraHeaders = {}) {
    return apiRequest('DELETE', endpoint, { requiresAuth, headers: extraHeaders });
}

async function apiPostFormData(endpoint, formData, requiresAuth = false) {
    return apiRequest('POST', endpoint, { formData, requiresAuth });
}