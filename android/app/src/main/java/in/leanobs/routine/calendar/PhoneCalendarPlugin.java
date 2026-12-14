package in.leanobs.routine.calendar;

import android.Manifest;
import android.content.ContentUris;
import android.database.Cursor;
import android.net.Uri;
import android.provider.CalendarContract;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import java.util.ArrayList;
import java.util.List;

/**
 * PhoneCalendar for data/calendars (RT-33): reads, never writes, the calendars
 * of every account on the phone (Google, Outlook, Exchange, local).
 */
@CapacitorPlugin(
    name = "PhoneCalendar",
    permissions = { @Permission(alias = "calendar", strings = { Manifest.permission.READ_CALENDAR }) }
)
public class PhoneCalendarPlugin extends Plugin {

    private boolean allowed(PluginCall call) {
        if (getPermissionState("calendar") == PermissionState.GRANTED) return true;
        call.reject("Calendar access is not allowed", "DENIED");
        return false;
    }

    @PluginMethod
    public void listCalendars(PluginCall call) {
        if (!allowed(call)) return;
        String[] cols = {
            CalendarContract.Calendars._ID,
            CalendarContract.Calendars.CALENDAR_DISPLAY_NAME,
            CalendarContract.Calendars.ACCOUNT_NAME,
            CalendarContract.Calendars.ACCOUNT_TYPE,
            CalendarContract.Calendars.CALENDAR_COLOR
        };
        JSArray list = new JSArray();
        try (Cursor c = getContext().getContentResolver()
                .query(CalendarContract.Calendars.CONTENT_URI, cols, null, null, null)) {
            while (c != null && c.moveToNext()) {
                JSObject o = new JSObject();
                o.put("id", String.valueOf(c.getLong(0)));
                o.put("name", c.getString(1));
                o.put("account", c.getString(2));
                o.put("accountType", c.getString(3));
                o.put("color", String.format("#%06X", 0xFFFFFF & c.getInt(4)));
                list.put(o);
            }
        } catch (Exception e) {
            call.reject("Couldn't read calendars", e);
            return;
        }
        JSObject result = new JSObject();
        result.put("calendars", list);
        call.resolve(result);
    }

    /** Event instances between from and to (epoch ms) in the given calendars; cancelled and declined ones left out. */
    @PluginMethod
    public void listEvents(PluginCall call) {
        if (!allowed(call)) return;
        Long from = call.getLong("from");
        Long to = call.getLong("to");
        JSArray ids = call.getArray("calendarIds", new JSArray());
        JSArray list = new JSArray();
        JSObject result = new JSObject();
        if (from == null || to == null || ids.length() == 0) {
            result.put("events", list);
            call.resolve(result);
            return;
        }
        List<String> args = new ArrayList<>();
        StringBuilder in = new StringBuilder();
        try {
            for (int i = 0; i < ids.length(); i++) {
                in.append(i == 0 ? "?" : ",?");
                args.add(ids.getString(i));
            }
        } catch (Exception e) {
            call.reject("Bad calendar list", e);
            return;
        }
        Uri.Builder b = CalendarContract.Instances.CONTENT_URI.buildUpon();
        ContentUris.appendId(b, from);
        ContentUris.appendId(b, to);
        String[] cols = {
            CalendarContract.Instances.EVENT_ID,
            CalendarContract.Instances.CALENDAR_ID,
            CalendarContract.Instances.TITLE,
            CalendarContract.Instances.BEGIN,
            CalendarContract.Instances.END,
            CalendarContract.Instances.ALL_DAY,
            CalendarContract.Instances.EVENT_LOCATION,
            CalendarContract.Instances.DESCRIPTION,
            CalendarContract.Instances.STATUS,
            CalendarContract.Instances.SELF_ATTENDEE_STATUS
        };
        String where = CalendarContract.Instances.CALENDAR_ID + " IN (" + in + ")";
        try (Cursor c = getContext().getContentResolver()
                .query(b.build(), cols, where, args.toArray(new String[0]), CalendarContract.Instances.BEGIN)) {
            while (c != null && c.moveToNext()) {
                if (c.getInt(8) == CalendarContract.Instances.STATUS_CANCELED) continue;
                if (c.getInt(9) == CalendarContract.Attendees.ATTENDEE_STATUS_DECLINED) continue;
                JSObject o = new JSObject();
                o.put("eventId", String.valueOf(c.getLong(0)));
                o.put("calendarId", String.valueOf(c.getLong(1)));
                o.put("title", c.getString(2));
                o.put("start", c.getLong(3));
                o.put("end", c.getLong(4));
                o.put("allDay", c.getInt(5) == 1);
                o.put("location", c.getString(6));
                o.put("description", c.getString(7));
                list.put(o);
            }
        } catch (Exception e) {
            call.reject("Couldn't read events", e);
            return;
        }
        result.put("events", list);
        call.resolve(result);
    }
}
