document.addEventListener(
  "DOMContentLoaded",
  function() {

    initialise();

    getCurrentURL();

    document
      .getElementById("uploadFavApps")
      .addEventListener("click", uploadFavAppsClick);

    document
      .getElementById("btnDownloadFavAppTemplate")
      .addEventListener("click", btnDownloadFavAppTemplateClick);

    document
      .getElementById("btnAddToFav")
      .addEventListener("click", btnAddToFavClick);

    document
      .getElementById("btnResetFav")
      .addEventListener("click", btnResetFavClick);

    if (document
      .getElementById("debugfav")) {
      document
        .getElementById("debugfav")
        .addEventListener("click", debugfavClick);
    }

  },
  false
);

var currenturl;

function debugfavClick() {
  initialise();
}



// Function to Initialise the Fav App Page
function initialise() {

  // Check if current page is a Fiori Apps -> Disable AddtoFav Button if not a fiori page
  checkFioriPage();

  var localfavappsdatastr = localStorage.getItem("favappsdata");
  var localfavappsdata = JSON.parse(localfavappsdatastr);
  if (localfavappsdata) {
    createFavAppsGrid(localfavappsdata);
  } else {
    $.getJSON(chrome.runtime.getURL("./favapps.json"), function(applist) {
      try {
        let checkvar = JSON.stringify(applist);
        JSON.parse(checkvar);
        createFavAppsGrid(applist);
      } catch (error) {
        alert(error);
      }

    });
  }

  function createFavAppsGrid(applist) {
    $('#favappscontainer').empty();
    $.each(applist.favapps, function(i, p) {

      debugger;
      hashname = p.apphash.substring(0, p.apphash.indexOf('?') < 0 ? p.apphash.length : p.apphash.indexOf('?'))
      hashparam = p.apphash.substring(p.apphash.indexOf('?') < 0 ? p.apphash.length : p.apphash.indexOf('?') + 1, p.apphash.length);
      urlparamsobj = new URLSearchParams(hashparam);

      var hoverText =  hashname + '\n \n';
      var flag = true;
      for (var [key, value] of urlparamsobj.entries()) {
        if (flag == true) {
          hoverText = hoverText + 'Parameters:';
          flag = false;
        }
        hoverText = hoverText + '\n' + key + ' -> ' + value;
      }

      $('#favappscontainer').append(
        $(document.createElement('button')).prop({
          type: 'button',
          innerHTML: p.appname,
          id: p.apphash,
          class: 'btn-styled',
          // title: p.desciption
          title: hoverText
        })
      );
      if (p.apphash) {
        document
          .getElementById(p.apphash)
          .addEventListener("click", btnHashChanger);
      }
    });
  }
}



function btnAddToFavClick() {

  chrome.tabs.query({
    active: true,
    currentWindow: true
  }, function(tabs) {
    let hashname;
    let url = tabs[0].url;
    let apptitle = tabs[0].title;

    if (url.indexOf('#') > 0) {
      var currenthash = url.substring(url.indexOf('#'));
      hashname = currenthash.substring(1, currenthash.indexOf('?') < 0 ? currenthash.length : currenthash.indexOf('?'));
    } else {
      return;
    }

    if (url.includes("/sap/bc/ui2/flp") ) 
    {} 
    else if (url.includes("/sap/bc/ui5_ui5/ui2/") )
    {}
    else {
      return;
    }
    var localfavappsdatastr = localStorage.getItem("favappsdata");
    if (localfavappsdatastr) {
      localfavappsdata = JSON.parse(localfavappsdatastr);
      var length = localfavappsdata.favapps.length;
    } else {
      btnResetFavClick();
      btnAddToFavClick();
      return;
    }

    var flag = null;
    for (var i = 0; i < length; i++) {
      if (localfavappsdata.favapps[i].apphash == currenthash)
        flag = 'X';
    }
    if (flag == null)
      localfavappsdata.favapps.push({
        appname: apptitle,
        apphash: currenthash,
        desciption: hashname
      });

    localfavappsdatastr = JSON.stringify(localfavappsdata);
    localStorage.setItem("favappsdata", localfavappsdatastr);
    initialise();
  });
}



//Upload Setting CLick Action
function uploadFavAppsClick() {
  var fileChooser = document.createElement("input");
  fileChooser.type = "file";
  fileChooser.addEventListener("change", function() {
    var favappsfile = this.files[0];
    var reader = new FileReader();
    reader.onload = function(e) {
      var filedata = e.target.result;

      try {
        JSON.parse(filedata);
        localStorage.setItem("favappsdata", filedata);
        initialise(); //initialise the UI on Page Load
        alert("Favorite Apps Uploaded Sucessfully");
      } catch (error) {
        alert(error);
      }


    };
    reader.readAsText(favappsfile);
  });
  fileChooser.click();
}




function getCurrentURL() {
  chrome.tabs.query({
      active: true,
      currentWindow: true
    },
    function(tabs) {
      currenturl = tabs[0].url;
      debugger;
    }
  );
}





function btnHashChanger() {
  chrome.runtime.sendMessage({
      message: "hashchanger",
      hash: event.srcElement.id,
      currenturl: currenturl
    },
    response => {
      console.log("Hash Changer");
    }
  );
}


// Check if current page is a Fiori Apps -> Disable AddtoFav Button if not a fiori page
function checkFioriPage() {
  chrome.tabs.query({
    active: true,
    currentWindow: true
  }, function(tabs) {
    let url = tabs[0].url;
    if (url.includes("/sap/bc/ui2/flp") || url.includes("/sap/bc/ui5_ui5/ui2/")) {
      document.getElementById("btnAddToFav").disabled = false;
      $("#btnAddToFav").removeClass("blockbuttondisabled");
      $("#btnAddToFav").addClass("blockbutton");
    } else {
      document.getElementById("btnAddToFav").disabled = true;
      $("#btnAddToFav").removeClass("blockbutton");
      $("#btnAddToFav").addClass("blockbuttondisabled");
    }
  });
}



function btnResetFavClick() {
  localStorage.setItem("favappsdata", `{ "favapps": [{ "appname": "Home", "apphash": "#Shell-home" , "desciption" : "Launchpad Home"} ] }`);
  initialise();
}




function btnDownloadFavAppTemplateClick() {
  var jsonstr = `
  {
  "favapps": [{
      "appname": "Home",
      "apphash": "#Shell-home"
    },
    {
      "appname": "<App Desc>",
      "apphash": "<#AppHash>"
    }
  ]
}`;
  var blob = new Blob([jsonstr], {
    type: "application/json"
  });

  var url = URL.createObjectURL(blob);
  chrome.downloads.download({
    url: url,
    filename: "FavApp_Template.json"
  });
}
