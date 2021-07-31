usernameInputbox = document.getElementById("USERNAME_FIELD-inner");
passwordInputbox = document.getElementById("PASSWORD_FIELD-inner");
loginButton = document.getElementById("LOGIN_LINK");
if (loginButton) {
  usernameInputbox.value = config.username;
  passwordInputbox.value = config.password;
  console.log("Login Details Filled");
  loginButton.click();
}

// ----------- Check the Button only after all scripts are executed

document.addEventListener("DOMContentLoaded",  pageFullyLoaded, false);
window.addEventListener("load", pageFullyLoaded, false);




function pageFullyLoaded(e) {
  loginButton = document.getElementById("LOGIN_LINK");
  console.log("Login Click function");
  if (loginButton) {
    loginButton.click();
      console.log("Login Button Clicked");
  }
}
