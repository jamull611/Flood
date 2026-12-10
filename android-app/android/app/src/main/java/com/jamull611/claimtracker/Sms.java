package com.jamull611.claimtracker;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.content.pm.PackageManager;
import android.os.Build;
import android.telephony.SmsManager;

import androidx.core.content.ContextCompat;

import java.util.ArrayList;

/** Sends a text from this phone's own number (GitHub download), or opens Messages with it ready (Play). */
final class Sms {
    private Sms() { }

    static String digits(String phone) {
        String d = phone == null ? "" : phone.replaceAll("[^0-9+]", "");
        String n = d.replace("+", "");
        if (n.length() == 10) return "+1" + n;
        if (n.length() == 11 && n.startsWith("1")) return "+" + n;
        return d;
    }

    static void send(Context c, String to, String body) throws Exception {
        if (ContextCompat.checkSelfPermission(c, Manifest.permission.SEND_SMS) != PackageManager.PERMISSION_GRANTED)
            throw new Exception("Texting permission is off for Claim Tracker");
        String num = digits(to);
        if (num.replace("+", "").length() < 10) throw new Exception("No valid phone number");
        if (body == null || body.trim().isEmpty()) throw new Exception("The message is empty");
        SmsManager sms = Build.VERSION.SDK_INT >= 31 ? c.getSystemService(SmsManager.class) : SmsManager.getDefault();
        if (sms == null) throw new Exception("This phone can't send texts");
        ArrayList<String> parts = sms.divideMessage(body);
        if (parts.size() > 1) sms.sendMultipartTextMessage(num, null, parts, null, null);
        else sms.sendTextMessage(num, null, body, null, null);
    }

    /** Opens the phone's texting app with the number and message filled in; the user taps Send. */
    static Intent composer(String to, String body) {
        return new Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + Uri.encode(digits(to))))
            .putExtra("sms_body", body == null ? "" : body)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    }
}
