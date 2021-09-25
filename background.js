chrome.runtime.onMessage.addListener((msg, sender, response) => {
  switch (msg.message) {

    case "AutoLoginClick":

      // ---------------------Start: Close All Other Tabs with same origin URL----
      var urlpattern = msg.origin + '/*';
      chrome.tabs.query({
        url: urlpattern
      }, function(tabs) {
        if (tabs) {
          for (var i = 0; i < tabs.length; i++) {
            chrome.tabs.remove(tabs[i].id);
          }
        }
      });
      // ---------------------End: Close All Other Tabs with same base URL----


      chrome.tabs.create({ //Create New Tab
        active: true,
        url: msg.url
      }, function(tab) {

        var config = {
          username: msg.username,
          password: msg.password
        };
        chrome.tabs.executeScript(null, {
            code: 'var config = ' + JSON.stringify(config)
          },
          function(tabId, changeInfo, tab) {
            chrome.tabs.executeScript(null, {
              file: "script/autologin-contentscript.js",
              runAt: "document_end"
            }, function() {

              // chrome.tabs.executeScript(null, {
              //   file: "script/autologin-contentscript.js",
              //   runAt: "document_end"
              // }, );
            });
          });
      })
      response("");


      break;



    case "hashchanger":
      var newhash = {
        hash: msg.hash
      };

      if (msg.currenturl.includes("/sap/bc/ui2/flp"))
        chrome.tabs.executeScript(null, {
            code: 'var newhash = ' + JSON.stringify(newhash)
          },
          function(tabId, changeInfo, tab) {
            chrome.tabs.executeScript(null, {
              file: "script/hashchanger-contentscript.js",
              runAt: "document_end"
            }, function() {});
          });
      response("");
      break;



    default:
      response("");
      break;
  }
});
