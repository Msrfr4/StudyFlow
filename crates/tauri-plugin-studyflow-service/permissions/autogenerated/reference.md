## Default Permission

StudyFlow foreground-service plugin. Intentionally grants nothing to the
webview: the service is driven from Rust only (sync_focus / sync_media),
so no frontend capability should ever include this permission set.

## Permission Table

<table>
<tr>
<th>Identifier</th>
<th>Description</th>
</tr>


<tr>
<td>

`studyflow-service:allow-acknowledge-actions`

</td>
<td>

Enables the acknowledge_actions command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`studyflow-service:deny-acknowledge-actions`

</td>
<td>

Denies the acknowledge_actions command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`studyflow-service:allow-check-permissions`

</td>
<td>

Enables the check_permissions command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`studyflow-service:deny-check-permissions`

</td>
<td>

Denies the check_permissions command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`studyflow-service:allow-register-listener`

</td>
<td>

Enables the register_listener command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`studyflow-service:deny-register-listener`

</td>
<td>

Denies the register_listener command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`studyflow-service:allow-remove-listener`

</td>
<td>

Enables the remove_listener command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`studyflow-service:deny-remove-listener`

</td>
<td>

Denies the remove_listener command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`studyflow-service:allow-request-permissions`

</td>
<td>

Enables the request_permissions command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`studyflow-service:deny-request-permissions`

</td>
<td>

Denies the request_permissions command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`studyflow-service:allow-sync-focus`

</td>
<td>

Enables the sync_focus command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`studyflow-service:deny-sync-focus`

</td>
<td>

Denies the sync_focus command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`studyflow-service:allow-sync-media`

</td>
<td>

Enables the sync_media command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`studyflow-service:deny-sync-media`

</td>
<td>

Denies the sync_media command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`studyflow-service:allow-take-pending-actions`

</td>
<td>

Enables the take_pending_actions command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`studyflow-service:deny-take-pending-actions`

</td>
<td>

Denies the take_pending_actions command without any pre-configured scope.

</td>
</tr>
</table>
