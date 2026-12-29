/** @type {import('tailwindcss').Config} */
module.exports = {
  presets: [require('local-suite-ui/tailwind-preset')],
  content: ['./public/index.html', './public/js/**/*.js']
};
