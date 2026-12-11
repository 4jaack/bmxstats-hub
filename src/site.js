import { createApp } from 'vue';
import RiderSearch from './RiderSearch.vue';
import SiteHeader from './SiteHeader.vue';

const header = document.querySelector('[data-site-header]');
createApp(SiteHeader, { page: header.dataset.siteHeader }).mount(header);

const search = document.querySelector('#search-section');
if (search) createApp(RiderSearch, { variant: 'home' }).mount(search);
