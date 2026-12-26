# Searchonymous

[![Build Status](https://travis-ci.org/MorbZ/Searchonymous.svg?branch=master)](https://travis-ci.org/MorbZ/Searchonymous)

Searchonymous helps to keep your Google searches private: When installed no account cookies are sent to Google while searching. That way Google will not be able to add the searches to the history of your account. Also you will not receive customized search results.

When the add-on is active it seems to Google that are logged out of your Google account during searches (see the the "Sign in" button at the top right). However you stay logged in on other Google services such as Youtube or Gmail.

Google saves search settings and AI Mode chats under a random ID, even if you are not signed in. Searchonymous uses a separate ID for your searches and never sends it together with your account cookies. As long as the ID exists, Google can connect your searches with each other. By default it is forgotten when you close the browser. If you want to keep your search settings and continue your AI chats later, choose "Keep" under "Search Settings and AI Chats" in the add-on settings.

If the ID is kept, AI Mode chats are also saved on your computer. You can open them with the button in the toolbar, even without a connection to Google, and continue them there. AI Overviews can be saved with the same button. Nothing is saved in private windows.

If Google needs to know your account, e.g. to change its settings, you can turn off Searchonymous with the button in the toolbar.

Please note that there are other means of tracking this add-on can't protect you against, such as using your IP address or browser fingerprint.

**[Help translate Searchonymous](https://poeditor.com/join/project/wbV4rQtHoY)**

## Alternative: Firefox Multi-Account Containers ##
[Firefox Multi-Account Containers](https://addons.mozilla.org/firefox/addon/multi-account-containers/) by Mozilla can also keep your searches separate from your account: Always open Google Search in its own container and don't sign in there. A container has its own cookies and website storage, so the separation is even stricter than with Searchonymous.

Searchonymous has other advantages:
* **No setup:** All Google domains are covered. Containers have to be assigned to each address, e.g. `www.google.com` and `www.google.de`.
* **Same tab:** You can search in any tab. A website that is assigned to a container is opened in a separate tab.
* **Only searches are signed out:** Google Maps, for example, stays signed in, even though it uses the same address as the search.
* **Private windows:** Searchonymous also works there if you allow it. Containers are not available in private windows.
* **Forgets by default:** The ID for your searches is deleted when you close the browser. A container keeps its cookies.
* **Saved AI answers:** AI Mode chats and AI Overviews can be saved on your computer and read without a connection to Google.

## Download ##
* [Searchonymous for Firefox](https://addons.mozilla.org/firefox/addon/searchonymous/)
* [Searchonymous for Chrome](https://chrome.google.com/webstore/detail/searchonymous/onhfdppooafpnnigbmnpnnjmbajggekc)
