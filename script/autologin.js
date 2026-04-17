var globalsettingsdata;
var globalopentabs = [];

var sharepointlogininfo = [];

document.addEventListener(
  "DOMContentLoaded",
  function() {

    init(); //initialise the UI on Page Load

    document
      .getElementById("btnAutoLogin")
      .addEventListener("click", btnAutoLoginClick);

    document
      .getElementById("uploadSettings")
      .addEventListener("click", uploadSettingsClick);

    document
      .getElementById("btndownloadsettingstemplate")
      .addEventListener("click", btndownloadsettingstemplateClick);

    if (document.getElementById("debug")) {
      document.getElementById("debug")
        .addEventListener("click", debugInit);
    }


    document
      .getElementById("btnAppSearch")
      .addEventListener("click", btnAppSearchClick);


  },
  false
);


// initializing Object
var currentUserSelection = {
  system: "",
  url: "",
  username: "",
  password: "",
  language: "",
  tabid: ""
};

var globalcurrentURLData = {
  url: "",
  hash: "",
  domain: "",
  origin: "",
  protocol: ""
};


function debugInit() {
  debugger;
  // document.getElementById("btnAddToFav").disabled = true;
  // $("#btnAddToFav").removeClass("blockbutton");
  // $("#btnAddToFav").addClass("blockbuttondisabled");

  init();

}


function btnAppSearchClick()
{

var AppID = document.getElementById("FAppId").value;
var Link = "https://fioriappslibrary.hana.ondemand.com/sap/fix/externalViewer/#/detail/Apps('" + AppID + "')/S21OP";
window.open(Link);


}



//Encypt Data
function encryptdata(message) {
  try {
    return CryptoJS.AES.encrypt(message, "pass").toString();
  } catch (e) {}
}

//Decrypt Data
function decryptdata(message) {
  try {
    return CryptoJS.AES.decrypt(message, "pass").toString(CryptoJS.enc.Utf8);
  } catch (e) {}
}


//Upload Setting CLick Action
function uploadSettingsClick() {
  var fileChooser = document.createElement("input");
  fileChooser.type = "file";
  fileChooser.addEventListener("change", function() {
    debugger;
    var settingsfile = this.files[0];
    var reader = new FileReader();
    reader.onload = function(e) {
      var filedata = e.target.result;

      try {
        JSON.parse(filedata);

        var encryptedfiledata = encryptdata(filedata);
        localStorage.setItem("settingsdata", encryptedfiledata)


        init(); //initialise the UI on Page Load
        alert("User Data Uploaded Sucessfully");
      } catch (error) {
        alert(error);
      }
    };
    reader.readAsText(settingsfile);
  });
  var form = document.createElement("form");
  form.appendChild(fileChooser);
  fileChooser.click();
}



// Action on Click of Auto Login Button
// Send Message to Background Script to Open New Tab and Login
function btnAutoLoginClick() {

  debugger;

  globalcurrentURLData = {
    url: "",
    hash: "",
    domain: "",
    origin: ""
  };

  if (currentUserSelection.system != '' && currentUserSelection.password != '') {

    var tempurlobj = new URL(currentUserSelection.url);
    globalcurrentURLData.url = currentUserSelection.url;
    globalcurrentURLData.origin = tempurlobj.origin;
    globalcurrentURLData.domain = tempurlobj.hostname;
    globalcurrentURLData.protocol = tempurlobj.protocol;

    chrome.cookies.getAll({
      url: globalcurrentURLData.origin
    }, function(cookies) {

      for (var j = 0; j < cookies.length; j++) {
        chrome.cookies.remove({
          "url": globalcurrentURLData.origin,
          "name": cookies[j].name
        });
      }

      chrome.runtime.sendMessage({
          message: "AutoLoginClick",
          username: currentUserSelection.username,
          password: currentUserSelection.password,
          language: currentUserSelection.language,
          url: currentUserSelection.url,
          origin: globalcurrentURLData.origin,
          tabid: currentUserSelection.tabid
        },
        response => {
          console.log(response.message);
        }
      );
    });
  }
}



function sharepointFetch(usersettings) {
  debugger;

  var updatedusersettings = [];

 if(usersettings.hasOwnProperty('sharepoint'))
 {
  if (usersettings.sharepoint.client_id) {

    var settings = {
      "url": "https://accounts.accesscontrol.windows.net/3cbcc3d3-094d-4006-9849-0d11d61f484d/tokens/OAuth/2/",
      "method": "POST",
      "timeout": 0,
      "headers": {
        "Content-Type": "application/x-www-form-urlencoded",
        "Accept": "application/json;odata=verbose"
      },
      "data": {
        "grant_type": "client_credentials",
        "client_id": usersettings.sharepoint.client_id,
        "client_secret": usersettings.sharepoint.client_secret,
        "resource": usersettings.sharepoint.resource,
      }
    };

    $.ajax(settings).done(function(response) {
      var auth;
      auth = 'Bearer ' + response.access_token;
      var settings = {
        "url": "SHAREPOINT LIST URL HERE",
        "method": "GET",
        "timeout": 0,
        "headers": {
          "Content-Type": "application/json;odata=verbose",
          "Accept": "application/json;odata=verbose",
          "Authorization": auth
        },
      };

      $.ajax(settings).done(function(response) {
        console.log(response);
        sharepointresponse = response;

        for (var j = 0; j < sharepointresponse.d.results.length; j++) { //Loop at Sharepoint Data
          var obj = sharepointresponse.d.results[j];
          for (var i = 0; i < usersettings.system.length; i++) { //Loop at current settings data
            if (usersettings.system[i].sys_id == obj.Title) {
              var tmp = {};
              usersettings.system[i].users.push({
                "username": obj.UserName,
                "password": obj.Password
              });
            }
          }
        }
      });
    });
  }
}
}



// Init function
// Reads the Settings file
// Updates the UI
function init() {

  var localusersettingsstrencypted = localStorage.getItem("settingsdata");
  var localusersettingsstr = decryptdata(localusersettingsstrencypted);

  try {
    var localusersettings = JSON.parse(localusersettingsstr);
  } catch (e) {
    return;
  }

  sharepointFetch(localusersettings);

  if (localusersettings) { //if localStrage has settings
    fillDetails(localusersettings);
    createQuickLinks(localusersettings);
  } else { //Get Settings from  settings file
    $.getJSON(chrome.extension.getURL("./settings.json"), function(settings) {
      fillDetails(settings);
      createQuickLinks(settings);
    });
  }

  function fillDetails(usersettings) { // Fill dropdown according to user data
    debugger;
    globalsettingsdata = usersettings;
    $('#systemselect').empty();
    $('#userselect').empty();
    $(".systemselect").append($('<option></option>').val('').html('')); //empty intial row
    if (usersettings.system)
      $.each(usersettings.system, function(i, p) {
        $(".systemselect").append($('<option></option>').val(p.sys_id).html(p.sys_id));
      });
  }

}




// Create Quick Links Anchor Tags
function createQuickLinks(usersettings) {
  $('#quicklinkscontainer').empty();
  if (usersettings.system)
    $.each(usersettings.system, function(i, p) {
      if (p.description) {
        $('#quicklinkscontainer').append(
          $(document.createElement('a')).prop({
            href: p.url,
            innerHTML: p.description,
            target: "_blank",
            style: "font-size:12px;color: #5A55A3;display:block" //new line
          })
        );
      }
    });
}




//  On Change of System in the Dropdown -> Update User Dropdown
$(".userselect-container").on("change", ".systemselect", function(e) {
  $('#userselect').empty();
  settings = globalsettingsdata;
  if (settings.system)
    $.each(settings.system, function(i, p) {
      if ($('.systemselect').val() == p.sys_id) {
        $(".userselect").append($('<option></option>').val('').html('')); //empty intial row
        if (p.users)
          $.each(p.users, function(i, p) {
            $(".userselect").append($('<option></option>').val(p.username).html(p.username));
          });
      }
    });
});




// On change of User
// Get current selection into global variable
$(".userselect-container").on("change", ".userselect", function(e) {
  currentUserSelection.username = $('.userselect').val();
  settings = globalsettingsdata;
  $.each(settings.system, function(i, p) {
    if ($('.systemselect').val() == p.sys_id) {
      currentUserSelection.url = p.url;
      currentUserSelection.system = $('.systemselect').val();
      $.each(p.users, function(i, p) {
        if ($('.userselect').val() == p.username) {
          currentUserSelection.password = p.password;
          if ( !!p.language )
          {
            currentUserSelection.language = p.language;
          }

        }
      });
    }
  });
});



// Fill System Details in the Drop Down
function fillSystemDetails() {
  $.getJSON(chrome.extension.getURL("./settings.json"), function(settings) {
    globalsettingsdata = settings;
    $('#systemselect').empty();
    $(".systemselect").append($('<option></option>').val('').html('')); //empty intial row
    if (settings.system)
      $.each(settings.system, function(i, p) {
        $(".systemselect").append($('<option></option>').val(p.sys_id).html(p.sys_id));
      });
  });
}



// Download Settings Template File
function btndownloadsettingstemplateClick() {
  var jsonstr = `{
  "system": [
    {
      "sys_id": "System 1 ID Here",
      "users": [
        {
          "username": "SampleUserId1",
          "password": "SampleUserId1Password",
          "language": "EN"    //Optional parameter, remove this for faster login with default language
        },
        {
          "username": "SampleUserId2",
          "password": "SampleUserId2Password" 
        }
      ],
      "url": "Lauchpad URL Here",
      "description": "System 1 Description Here"
    },
    {
      "sys_id": "System 2 ID Here",
      "users": [
        {
          "username": "SampleUserId1",
          "password": "SampleUserId1Password" 
        },
        {
          "username": "SampleUserId2",
          "password": "SampleUserId2Password" 
        }
      ],
      "url": "Lauchpad URL Here",
      "description": "System 2 Description Here"
    }
  ]
}`;

  var blob = new Blob([jsonstr], {
    type: "application/json"
  });

  var url = URL.createObjectURL(blob);
  chrome.downloads.download({
    url: url,
    filename: "Settings_Template.json"
  });
}
