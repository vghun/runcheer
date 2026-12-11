// The background task must be defined before the app starts, outside any component.
import './src/background/location-task';
import { registerRootComponent } from 'expo';
import App from './App';

registerRootComponent(App);
