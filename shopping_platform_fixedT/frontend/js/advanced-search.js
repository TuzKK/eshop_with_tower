// Advanced search and filtering functionality
const searchState = {
    selectedCategory: '',
    priceRange: '',
    selectedTags: new Set(),
    searchQuery: '',
    allTags: new Set()
};

// DOM Elements for advanced search
const searchElements = {
    advancedSearchInput: document.getElementById('advanced-search-input'),
    advancedSearchBtn: document.getElementById('advanced-search-btn'),
    categoryFilter: document.getElementById('category-filter'),
    priceMin: document.getElementById('price-min'),
    priceMax: document.getElementById('price-max'),
    priceMinDisplay: document.getElementById('price-min-display'),
    priceMaxDisplay: document.getElementById('price-max-display'),
    sliderTrack: document.querySelector('.slider-track'),
    tagsCloudContainer: document.getElementById('tags-cloud-container'),
    clearFiltersBtn: document.getElementById('clear-filters')
};

// Initialize advanced search
function initAdvancedSearch() {
    extractAllTags();
    renderTagCloud();
    // NOTE: populateCategories() is called from main.js after products are loaded
    // Wait for products to be loaded before setting up price slider
    if (appState.products && appState.products.length > 0) {
        setupPriceSlider();
    } else {
        // If products not loaded yet, setup slider later
        const checkProducts = setInterval(() => {
            if (appState.products && appState.products.length > 0) {
                clearInterval(checkProducts);
                setupPriceSlider();
            }
        }, 500);
    }
    setupSearchEventListeners();
}

// Setup Price Slider
function setupPriceSlider() {
    if (!searchElements.priceMin || !searchElements.priceMax) return;

    // Calculate max price from products
    let maxProductPrice = 1000; // Default fallback
    if (appState.products && appState.products.length > 0) {
        const prices = appState.products.map(p => p.price);
        maxProductPrice = Math.max(...prices);
    }
    
    // Round up to nearest 100 to match slider step
    const maxLimit = Math.ceil(maxProductPrice / 100) * 100;
    
    // Update slider attributes
    searchElements.priceMin.max = maxLimit;
    searchElements.priceMax.max = maxLimit;
    searchElements.priceMax.value = maxLimit;
    searchElements.priceMaxDisplay.textContent = `$${maxLimit}`;

    function updateSlider() {
        let minVal = parseInt(searchElements.priceMin.value);
        let maxVal = parseInt(searchElements.priceMax.value);

        if (minVal > maxVal) {
            let tmp = minVal;
            minVal = maxVal;
            maxVal = tmp;
        }

        searchElements.priceMinDisplay.textContent = `$${minVal}`;
        searchElements.priceMaxDisplay.textContent = `$${maxVal}`;
        
        searchState.priceRange = `${minVal}-${maxVal}`;
        
        // Fill the slider track
        const minPercent = (minVal / searchElements.priceMin.max) * 100;
        const maxPercent = (maxVal / searchElements.priceMax.max) * 100;
        
        if (searchElements.sliderTrack) {
            searchElements.sliderTrack.style.left = `${minPercent}%`;
            searchElements.sliderTrack.style.width = `${maxPercent - minPercent}%`;
        }
    }

    searchElements.priceMin.addEventListener('input', () => {
        updateSlider();
        performAdvancedSearch();
    });
    
    searchElements.priceMax.addEventListener('input', () => {
        updateSlider();
        performAdvancedSearch();
    });
    
    // Initialize slider track
    updateSlider();
}

// Extract all unique tags from products (og code)
// function extractAllTags() {
//     searchState.allTags.clear();
    
//     if (!appState.products) return;
    
//     // Only extract tags if a category is selected
//     if (!searchState.selectedCategory) return;
    
//     // Filter products based on selected category
//     const productsToScan = appState.products.filter(p => p.category === searchState.selectedCategory);
    
//     productsToScan.forEach(product => {
//         if (product.tags && Array.isArray(product.tags)) {
//             product.tags.forEach(tag => {
//                 if (typeof tag === 'string' && tag.trim()) {
//                     searchState.allTags.add(tag.toLowerCase());
//                 }
//             });
//         }
//     });
// }

function extractAllTags() {
    // FIX: Wait for products
    if (!appState.products || appState.products.length === 0) {
        setTimeout(extractAllTags, 500);
        return;
    }

    searchState.allTags.clear();
    appState.products.forEach(product => {
        if (product.tags && Array.isArray(product.tags)) {
            product.tags.forEach(tag => searchState.allTags.add(tag.trim().toLowerCase()));
        }
    });
    // Trigger render after extraction
    renderTagCloud();
}

function renderTagCloud() {
    if (!searchElements.tagsCloudContainer) return;
    searchElements.tagsCloudContainer.innerHTML = '';
    
    if (searchState.allTags.size === 0) {
        searchElements.tagsCloudContainer.innerHTML = '<span class="no-tags">No tags found</span>';
        return;
    }
    
    Array.from(searchState.allTags).sort().forEach(tag => {
        const tagElement = document.createElement('div');
        tagElement.className = `tag-option ${searchState.selectedTags.has(tag) ? 'active' : ''}`;
        tagElement.textContent = tag;
        tagElement.onclick = () => {
            if (searchState.selectedTags.has(tag)) {
                searchState.selectedTags.delete(tag);
            } else {
                searchState.selectedTags.add(tag);
            }
            renderTagCloud();
            performAdvancedSearch();
        };
        searchElements.tagsCloudContainer.appendChild(tagElement);
    });
}

// Toggle tag selection
function toggleTag(tag) {
    if (searchState.selectedTags.has(tag)) {
        searchState.selectedTags.delete(tag);
    } else {
        searchState.selectedTags.add(tag);
    }
    
    renderTagCloud();
    performAdvancedSearch();
}

// populateCategories is called from main.js after products are loaded
function populateCategories() {
    const categoryFilter = document.getElementById('category-filter');
    if (!categoryFilter || !appState.products) return;

    const seen = {};
    appState.products.forEach(p => {
        if (p.category_id && p.category && p.category !== 'General') {
            seen[String(p.category_id)] = p.category;
        }
    });

    categoryFilter.innerHTML = '<option value="">All Categories</option>';
    Object.keys(seen).sort((a, b) => seen[a].localeCompare(seen[b])).forEach(id => {
        const option = document.createElement('option');
        option.value = id;            // numeric ID as string — for filtering
        option.textContent = seen[id]; // readable name — for display
        categoryFilter.appendChild(option);
    });
}

// Setup search event listeners
function setupSearchEventListeners() {
    // Advanced search button
    if (searchElements.advancedSearchBtn) {
        searchElements.advancedSearchBtn.addEventListener('click', () => {
            if (searchElements.advancedSearchInput)
                searchState.searchQuery = searchElements.advancedSearchInput.value;
            performAdvancedSearch();
        });
    }

    // Enter key or live input in sidebar search box
    if (searchElements.advancedSearchInput) {
        searchElements.advancedSearchInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                searchState.searchQuery = searchElements.advancedSearchInput.value;
                performAdvancedSearch();
            }
        });
        searchElements.advancedSearchInput.addEventListener('input', () => {
            searchState.searchQuery = searchElements.advancedSearchInput.value;
            performAdvancedSearch();
        });
    }
    
    // Category filter
    if (searchElements.categoryFilter) {
        searchElements.categoryFilter.addEventListener('change', (e) => {
            searchState.selectedCategory = e.target.value;
            // Clear selected tags when category changes as they might not be relevant
            searchState.selectedTags.clear();
            // Re-extract tags based on new category
            extractAllTags();
            renderTagCloud();
            performAdvancedSearch();
        });
    }
    
    // Price filter (Slider) logic handled in setupPriceSlider, removed old dropdown listener
    
    // Clear filters button
    if (searchElements.clearFiltersBtn) {
        searchElements.clearFiltersBtn.addEventListener('click', clearFilters);
    }

}

function performAdvancedSearch() {
    let filtered = appState.products;

    // Filter by text query — name, description, tags, category (spec C2)
    const q = (searchState.searchQuery || '').trim().toLowerCase();
    if (q) {
        filtered = filtered.filter(p => {
            const inName = (p.name || '').toLowerCase().includes(q);
            const inDesc = (p.description || '').toLowerCase().includes(q);
            const inTags = Array.isArray(p.tags) && p.tags.some(t => t.toLowerCase().includes(q));
            const inCat  = (p.category || '').toLowerCase().includes(q);
            return inName || inDesc || inTags || inCat;
        });
    }

    // Filter by Category — always compare as strings
    if (searchState.selectedCategory) {
        filtered = filtered.filter(p => String(p.category_id) === String(searchState.selectedCategory));
    }

    // Filter by Tags — case-insensitive (spec C3)
    if (searchState.selectedTags.size > 0) {
        filtered = filtered.filter(p => {
            const productTags = Array.isArray(p.tags) ? p.tags.map(t => t.toLowerCase()) : [];
            return Array.from(searchState.selectedTags).every(tag => productTags.includes(tag.toLowerCase()));
        });
    }

    // Filter by Price (spec C3)
    if (searchState.priceRange) {
        const [min, max] = searchState.priceRange.split('-').map(Number);
        filtered = filtered.filter(p => p.price >= min && p.price <= max);
    }

    appState.filteredProducts = filtered;
    appState.currentPage = 1;
    renderProducts();
    updateSearchResultsInfo(filtered.length);
}

// Update search results info
function updateSearchResultsInfo(count) {
    const infoElement = document.getElementById('search-results-info');
    if (infoElement) {
        if (searchState.searchQuery || searchState.selectedCategory || searchState.priceRange || searchState.selectedTags.size > 0) {
            infoElement.textContent = `Found ${count} product${count !== 1 ? 's' : ''}`;
            infoElement.style.display = 'inline-block';
        } else {
            infoElement.style.display = 'none';
        }
    }
}

// Clear all filters
function clearFilters() {
    searchState.searchQuery = '';
    searchState.selectedCategory = '';
    searchState.priceRange = '';
    searchState.selectedTags.clear();
    
    if (searchElements.advancedSearchInput) searchElements.advancedSearchInput.value = '';
    if (searchElements.categoryFilter) searchElements.categoryFilter.value = '';
    // Also clear the navbar search input so it doesn't show a stale query
    const navInput = document.getElementById('search-input');
    if (navInput) navInput.value = '';
    
    // Reset Price Slider
    if (searchElements.priceMin && searchElements.priceMax) {
        // Calculate dynamic max limit again just in case
        let maxLimit = 10000;
        if (appState.products && appState.products.length > 0) {
            const prices = appState.products.map(p => p.price);
            maxLimit = Math.ceil(Math.max(...prices) / 100) * 100;
        }
        
        searchElements.priceMin.value = 0;
        searchElements.priceMax.value = maxLimit;
        // Manually trigger input event to update display and state
        searchElements.priceMin.dispatchEvent(new Event('input'));
    }
    
    extractAllTags(); // Reset to show all tags
    renderTagCloud();
    performAdvancedSearch();
}

// Initialize when DOM is loaded
document.addEventListener('DOMContentLoaded', initAdvancedSearch);