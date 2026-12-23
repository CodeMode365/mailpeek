import type { Theme } from 'vitepress';
import DefaultTheme from 'vitepress/theme';
import DemoBatch from './components/DemoBatch.vue';
import DemoCheck from './components/DemoCheck.vue';
import DemoDomain from './components/DemoDomain.vue';
import DemoSignals from './components/DemoSignals.vue';
import Playground from './components/Playground.vue';
import './style.css';

export default {
  extends: DefaultTheme,
  enhanceApp({ app }) {
    app.component('DemoBatch', DemoBatch);
    app.component('DemoCheck', DemoCheck);
    app.component('DemoDomain', DemoDomain);
    app.component('DemoSignals', DemoSignals);
    app.component('Playground', Playground);
  },
} satisfies Theme;
