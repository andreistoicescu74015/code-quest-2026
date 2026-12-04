// The entry file of the application.
// The secure random generator has to be in place before any other module loads,
// because the cryptographic libraries look for it as soon as they are imported.
import './src/platform/random';

import 'expo-router/entry';
