chrome.runtime.onMessage.addListener((msg, sender, response) => {
  switch (msg.message) {

    case "AutoLoginClick":

      // ---------------------Start: Close All Other Tabs with same origin URL----
      var urlpattern = msg.origin + '/*';
      chrome.tabs.query({
        url: urlpattern
      }, function (tabs) {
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
      }, function (tab) {

        var config = {
          username: msg.username,
          password: msg.password,
          language: msg.language
        };

        var executionflag = false;
        chrome.tabs.onUpdated.addListener(function (tabId, changeInfo, tab) {
          if (changeInfo.status == 'complete' && tab.status == 'complete' && tab.url != undefined && tab.active && executionflag === false) {
            executionflag = true;
            chrome.scripting.executeScript({
              target: {
                tabId: tab.id
              },
              func: executeLogonScript,
              args: [config],
            });
          }
        });


        function executeLogonScript(config) {

          console.log("Content Script Execution Started");
          ////-----------Start: For Fiori Launchpad-----------------------
          usernameInputbox = document.getElementById("USERNAME_FIELD-inner");
          passwordInputbox = document.getElementById("PASSWORD_FIELD-inner");
          languageSelection = document.getElementById("LANGUAGE_SELECT");
          loginButton = document.getElementById("LOGIN_LINK");
          if (loginButton) {

            usernameInputbox.value = config.username;
            passwordInputbox.value = config.password;
            console.log("Language:" + config.language);
            if (!!config.language) {  //If language is supplied, delay click by 3 seconds
              languageSelection.value = config.language;  
              setTimeout(function () {
                loginButton.click();
              }, 3000);
            }
            else
            {
              loginButton.click();
            }
 

          }

          ////-----------End: For Fiori Launchpad-----------------------  
          else {
            ////-----------Start: For Enterprise Portal----------------------
            usernameInputboxEP = document.getElementById("logonuidfield");
            passwordInputboxEP = document.getElementById("logonpassfield");
            loginButtonEP = document.getElementsByName("uidPasswordLogon");
            if (loginButtonEP[0]) {
              usernameInputboxEP.value = config.username;
              passwordInputboxEP.value = config.password;
              console.log("Login Details Filled");
              loginButtonEP[0].click();
            }
            ////-----------End: For Enterprise Portal----------------------

          }
          // ----------- Check the Button only after all scripts are executed

          document.addEventListener("DOMContentLoaded", pageFullyLoaded, false);
          window.addEventListener("load", pageFullyLoaded, false);

          function pageFullyLoaded(e) {
            loginButton = document.getElementById("LOGIN_LINK");
            console.log("Login Click function");
            if (loginButton) {
              loginButton.click();
              // console.log("Login Button Clicked");
            }
          }
        }
      });

      response("Done");
      break;



    case "hashchanger":


      var newhash_arg = {
        hash: msg.hash
      };

      function executeHashChangerScript(newhash_arg) {
        var newhash = newhash_arg;
        var l = location;
        if (l.href.includes("/sap/bc/ui2/flp") || l.href.includes("/sap/bc/ui5_ui5/ui2/")) {
          l.href = l.href.replace(l.hash, newhash.hash);
        }
      }


      if (msg.currenturl.includes("/sap/bc/ui2/flp") || msg.currenturl.includes("/sap/bc/ui5_ui5/ui2/"))

        chrome.tabs.query({
          active: true,
          currentWindow: true
        }, function (tabs) {
          var currTab = tabs[0];
          if (currTab) {
            chrome.scripting.executeScript({
              target: {
                tabId: currTab.id
              },
              func: executeHashChangerScript,
              args: [newhash_arg],
            });
          }
        });

      response("");
      break;



    default:
      response("");
      break;
  }
});
