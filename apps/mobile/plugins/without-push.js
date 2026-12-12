// Free Apple ID (personal team) builds cannot sign the Push Notifications capability.
// The app uses only local notifications (expo-notifications), so drop "aps-environment"
// that prebuild adds. Remove this plugin once the app is signed with a paid developer account
// and real push (FCM / Expo Push) is added.
const { withEntitlementsPlist } = require('expo/config-plugins');

module.exports = function withoutPush(config) {
  return withEntitlementsPlist(config, (c) => {
    delete c.modResults['aps-environment'];
    return c;
  });
};
